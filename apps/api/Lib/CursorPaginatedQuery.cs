using Microsoft.AspNetCore.Mvc;

namespace PublyApp.Api.Lib;

public class CursorPaginatedQuery : PaginatedQuery {
	[FromQuery(Name = "cursor")] public string? Cursor { get; set; }

	public string? GetCursor() {
		if (this.Cursor is null) {
			return null;
		}

		return this.Cursor;
	}
}
