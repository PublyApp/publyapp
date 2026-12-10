namespace PublyApp.Api.Lib.Settings;

/// <summary>
/// Typed pagination settings, injected where a page size default is needed
/// instead of reading the static <c>AppEnvironment.Instance</c>.
/// This is the reference slice for the typed-settings migration (#2743):
/// one small record per need, built once from <see cref="AppEnvironment"/>
/// (the single place that reads and validates variables), registered as a
/// singleton, constructor-injected by the consumer.
/// </summary>
public sealed record PaginationSettings(int DefaultLimit) {
	public static PaginationSettings FromEnvironment(
		AppEnvironment environment
	) {
		return new PaginationSettings(
			environment.PAGINATION_DEFAULT_LIMIT
		);
	}
}
