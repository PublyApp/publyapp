using Microsoft.AspNetCore.Mvc;

namespace PublyApp.Api.Lib;

/// <summary>
/// Query parameters and parsing shared by offset and cursor pagination.
/// </summary>
public abstract class PaginatedQuery {
	[FromQuery(Name = "limit")] public string? Limit { get; set; }
	[FromQuery(Name = "sort_id")] public string? SortId { get; set; }
	[FromQuery(Name = "sort_order")] public string? SortOrder { get; set; }

	public int? GetLimit() {
		return PaginatedQuery.ParseLimit(this.Limit);
	}

	/// <summary>Shares the exact limit parse with DTOs that carry no sort parameters.</summary>
	public static int? ParseLimit(string? raw) {
		if (raw is null) {
			return null;
		}
		if (!int.TryParse(raw, out var limit)) {
			throw new ArgumentException(
				"Limit must be a valid number", nameof(PaginatedQuery.Limit)
			);
		}
		return limit;
	}

	public string? GetSortId() {
		return this.SortId;
	}

	public SortOrder GetSortOrder() {
		if (this.SortOrder is null) {
			return Lib.SortOrder.Desc;
		}
		if (this.SortOrder.Equals("asc", StringComparison.OrdinalIgnoreCase)) {
			return Lib.SortOrder.Asc;
		}
		if (this.SortOrder.Equals("desc", StringComparison.OrdinalIgnoreCase)) {
			return Lib.SortOrder.Desc;
		}
		throw new ArgumentException("SortOrder must equal 'asc' or 'desc'", nameof(this.SortOrder));
	}
}
