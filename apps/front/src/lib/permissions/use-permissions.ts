import { skipToken } from '@tanstack/react-query';
import { tenantPermissionsApi } from '~/lib/query/permissions-api';
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';

import {
	NO_PERMISSIONS,
	toEffectivePermissions,
	type EffectivePermissions,
} from './effective-permissions';

export type PermissionsView = {
	status: 'pending' | 'error' | 'ready';
	/** Closed (false) unless `status` is `ready`. */
	can: EffectivePermissions['can'];
};

/** Tenant scope only for now (the staff scope joins in a later PR).
 * Facade: one question, « may the signed-in user do K in this scope? ».
 * Owns the endpoint, client, cache key and activation (tenant of the active
 * workspace). Errors never reach the caller: they close the gate. */
export const usePermissions = (): PermissionsView => {
	const tenantId = useResolvedWorkspaceTenantId();
	const query = tenantPermissionsApi.effectivePermissions.useQuery({
		variables: tenantId ?? skipToken,
		select: toEffectivePermissions,
	});

	// Stale data wins over a failed refetch (session-stable, as before).
	if (query.isSuccess || query.data !== undefined) {
		return { status: 'ready', can: query.data.can };
	}
	if (query.isError) {
		return { status: 'error', can: NO_PERMISSIONS.can };
	}

	return { status: 'pending', can: NO_PERMISSIONS.can };
};
