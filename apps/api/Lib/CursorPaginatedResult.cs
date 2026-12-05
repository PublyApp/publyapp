namespace PublyApp.Api.Lib;

/// <summary>
/// Paginated result wrapper.
/// </summary>
public class CursorPaginatedResult<T> {
	/// <summary>
	/// The data items.
	/// </summary>
	public List<T> Data { get; set; } = [];

	/// <summary>
	/// The cursor for the next page, when one exists.
	/// </summary>
	public string? NextCursor { get; set; } = null;
}
