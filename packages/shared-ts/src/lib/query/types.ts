export interface ClientAccessor<TApiClient = unknown> {
	getOrCreateClient: (tenantId: string) => TApiClient;
	getOrCreateStaffClient: () => TApiClient;
	/**
	 * A client scoped to the tenant session token but not to any single
	 * tenant ID — for session-gated endpoints that list/act across all of the
	 * user's tenant memberships (e.g. the tenant picker), which don't take an
	 * `X-Tenant-Id` header.
	 */
	getOrCreateTenantScopeClient: () => TApiClient;
	getOrCreateAnonymousClient: () => TApiClient;
}
