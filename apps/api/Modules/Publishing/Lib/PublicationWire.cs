using PublyApp.Api.Modules.Publishing.Entities;

namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>
/// Wire formatting for publication status (snake_case wire values per repo rule).
/// </summary>
public static class PublicationWire {
	public static string FormatStatus(PublicationStatus status) {
		return status switch {
			PublicationStatus.Scheduled => "scheduled",
			PublicationStatus.InProgress => "in_progress",
			PublicationStatus.Published => "published",
			PublicationStatus.Failed => "failed",
			PublicationStatus.Paused => "paused",
			_ => throw new ArgumentOutOfRangeException(
				nameof(status), status, "Unhandled PublicationStatus"
			),
		};
	}
}
