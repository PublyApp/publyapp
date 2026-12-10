import { skipToken } from '@tanstack/react-query';
import { useMemo } from 'react';
import { currentUserApi } from '~/lib/query/permissions-api';
// The ACTIVE WORKSPACE tenant as the shell itself resolves it (persisted
// preference when it names an active tenant in the picker list, otherwise a
// lone active tenant auto-resolves) — NOT an auth source: the tenant-scoped
// session cookie authorizes the request; this value only picks the
// ?tenant_id= scope. Reading through the shell's own resolver keeps this gate
// and TenantAuthFilter on the same tenant even when the preference was never
// written (selection persists only through an explicit picker choice).
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';

const WILDCARD_SENTINEL = '*';

/** Tenant keys of the ACTIVE WORKSPACE tenant (declaration and rationale:
 * `currentUserApi.tenantPermissionKeys`). Enabled only once a tenant is
 * resolved: no request fires without a usable scope. */
const useTenantScopedAuthDataQuery = () => {
	const tenantId = useResolvedWorkspaceTenantId();

	return currentUserApi.tenantPermissionKeys.useQuery({
		variables: tenantId ?? skipToken,
	});
};

/** Permission gate for UI affordances. Defaults to `false` while the session
 * loads or before a workspace tenant is resolved — actions appear late, never
 * act without the right. */
export const useHasTenantPermission = (key: string): boolean => {
	const { data } = useTenantScopedAuthDataQuery();
	const rawKeys = data?.tenantPermissionKeys;

	return useMemo(() => {
		if (!rawKeys || rawKeys.length === 0) {
			return false;
		}

		// "*" is the full-access sentinel materialised by the backend (C3 A4):
		// holders of the tenant's full-access role pass every gate.
		return rawKeys.includes(key) || rawKeys.includes(WILDCARD_SENTINEL);
	}, [rawKeys, key]);
};

/** Convenience wrapper for the social slice. */
export const useCanManageSocialAccounts = (): boolean =>
	useHasTenantPermission('tenant.socialaccounts.manage');

// Deleted: useCanViewIntegrations was exported but never consumed. The Integrations
// screen gate is `useCanManageSocialAccounts` — a view-only holder must not see
// action affordances, and the route itself is independently protected server-side.
// Wire it on the rail entry's `requiredPermissions` only if a secondary-panel
// entry or rail visibility filter for Integrations is added.
