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
	/** Closed (false) unless `status` is `ready`. */
	hasFullAccess: boolean;
};

/** Tenant scope only for now (the staff scope joins in a later PR).
 * Facade: one question, « may the signed-in user do K in this scope? ».
 * Owns the endpoint, client, cache key and activation (tenant of the active
 * workspace). Errors never reach the caller: they close the gate. */
export const usePermissions = (
	options: { enabled?: boolean } = {},
): PermissionsView => {
	// `enabled: false` (the shell on a staff surface) keeps the picker and the
	// permissions request idle: both authenticate with the tenant session only.
	const enabled = options.enabled ?? true;
	const tenantId = useResolvedWorkspaceTenantId({ enabled });
	const query = tenantPermissionsApi.effective.useQuery({
		variables: enabled && tenantId !== null ? tenantId : skipToken,
		select: toEffectivePermissions,
	});

	// Not applicable on this surface: never surface a cached tenant result.
	if (!enabled) {
		return { status: 'pending', ...NO_PERMISSIONS };
	}
	// Stale data wins over a failed refetch (session-stable, as before).
	if (query.isSuccess || query.data !== undefined) {
		return { status: 'ready', ...query.data };
	}
	if (query.isError) {
		return { status: 'error', ...NO_PERMISSIONS };
	}

	return { status: 'pending', ...NO_PERMISSIONS };
};
