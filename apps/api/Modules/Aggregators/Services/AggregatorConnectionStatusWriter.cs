using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;

namespace PublyApp.Api.Modules.Aggregators.Services;

/// <summary>
/// The ONE status write for a checked key, shared by the tenant CRUD service and the
/// publish path's key-store adapter. A single conditional UPDATE: the row changes only
/// while it still holds the key version that was checked, so a key rotated between the
/// read and the write is never flagged by an answer about the old one. The tenant query
/// filter scopes the statement like every other query on the context.
/// </summary>
public static class AggregatorConnectionStatusWriter {
	/// <summary>True when the row still held <paramref name="protectedKey"/> and was updated.</summary>
	public static async Task<bool> SetStatusAsync(
		AppDbContext db,
		AggregatorKind kind,
		Guid? connectionId,
		string? protectedKey,
		AggregatorConnectionStatus status,
		string? lastError,
		CancellationToken cancellationToken
	) {
		var now = DateTime.UtcNow;
		var updated = await db.AggregatorConnection
			.Where(c => c.Kind == kind
				&& !c.IsDeleted
				&& (connectionId == null || c.Id == connectionId)
				&& (protectedKey == null || c.ProtectedApiKey == protectedKey))
			.ExecuteUpdateAsync(
				setters => setters
					.SetProperty(c => c.Status, status)
					.SetProperty(c => c.LastCheckedAt, now)
					.SetProperty(c => c.LastError, lastError)
					.SetProperty(c => c.UpdatedAt, now),
				cancellationToken
			);
		return updated > 0;
	}
}
