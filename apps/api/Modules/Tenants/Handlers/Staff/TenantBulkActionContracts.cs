namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

// Wire-contract types, kept in the handler layer and distinct from the same-named
// service records (TenantAsStaffService.cs, which also carries SucceededIds) so a
// future refactor of the service record can't silently mutate the public API
// contract and the generated Kiota client.
public sealed class BulkTenantActionResult {
	public required int SucceededCount { get; init; }
	public required int FailedCount { get; init; }
	public required List<BulkTenantActionFailedItem> FailedItems { get; init; }
}

public sealed class BulkTenantActionFailedItem {
	public required Guid TenantId { get; init; }
	public required string Error { get; init; }
}
