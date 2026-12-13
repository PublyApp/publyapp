using Microsoft.AspNetCore.Mvc;

namespace PublyApp.Api.Lib;

public class OffsetPaginatedQuery : PaginatedQuery {
	[FromQuery(Name = "page")] public string? Page { get; set; }

	public int? GetPage() {
		if (this.Page is null) {
			return null;
		}

		if (!int.TryParse(this.Page, out var page)) {
			throw new ArgumentException("Page must be a valid number", nameof(this.Page));
		}
		return page;
	}
}
