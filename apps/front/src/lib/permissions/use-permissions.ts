import { skipToken } from '@tanstack/react-query';
import { tenantPermissionsApi } from '~/lib/query/permissions-api';
import {
	useResolvedWorkspaceTenantId,
	useTenantsForPickerQuery,
} from '~/lib/query/tenants-for-picker';

import {
	NO_PERMISSIONS,
	toEffectivePermissions,
	type EffectivePermissions,
} from './effective-permissions';

export type PermissionsView = {
	/** `error`: the permissions cannot be known (the request failed, or no
	 * workspace is chosen). `pending`: an answer is still on its way. */
	status: 'pending' | 'error' | 'ready';
	/** Closed (false) unless `status` is `ready`. */
	can: EffectivePermissions['can'];
	/** Closed (false) unless `status` is `ready`. */
	hasFullAccess: boolean;
	/** Asks for the rights again (the retry offered when they failed to load). */
	retry: () => void;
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
	const { isPending: isPickerPending } = useTenantsForPickerQuery({ enabled });
	const query = tenantPermissionsApi.effective.useQuery({
		variables: enabled && tenantId !== null ? tenantId : skipToken,
		select: toEffectivePermissions,
	});
	const retry = () => void query.refetch();

	// Not applicable on this surface: never surface a cached tenant result.
	if (!enabled) {
		return { status: 'pending', ...NO_PERMISSIONS, retry };
	}
	// Stale data wins over a failed refetch (session-stable, as before).
	if (query.isSuccess || query.data !== undefined) {
		return { status: 'ready', ...query.data, retry };
	}
	if (query.isError || (tenantId === null && !isPickerPending)) {
		return { status: 'error', ...NO_PERMISSIONS, retry };
	}

	return { status: 'pending', ...NO_PERMISSIONS, retry };
};
