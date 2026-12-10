import { useQuery } from '@tanstack/react-query';
import type { QueryKey } from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';

import {
	NO_PERMISSIONS,
	toEffectivePermissions,
	type EffectivePermissions,
	type PermissionsPayload,
} from './effective-permissions';

type TenantPermissionsVariables = { tenantId: string | null };

/** Preload spec (#2340) for the loaders: `{ options, variables: { tenantId } }`. */
export const tenantPermissionsQueryOptions = {
	queryKey: ({ tenantId }: TenantPermissionsVariables): QueryKey => [
		'tenant',
		'effective-permissions',
		tenantId,
	],
	fetcher: async ({
		tenantId,
	}: TenantPermissionsVariables): Promise<PermissionsPayload> => {
		const client = getClientManager().getOrCreateTenantScopeClient();
		const result = await client.auth.scopeAuthData.get({
			queryParameters: { scope: tenantId as string },
		});

		return result ?? {};
	},
	// Session-stable: roles change through admin actions; login/logout clear
	// the whole cache.
	staleTime: Infinity,
};

export type PermissionsView = {
	status: 'pending' | 'error' | 'ready';
	/** Closed (false) unless `status` is `ready`. */
	can: EffectivePermissions['can'];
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
	const query = useQuery({
		queryKey: tenantPermissionsQueryOptions.queryKey({ tenantId }),
		queryFn: () => tenantPermissionsQueryOptions.fetcher({ tenantId }),
		enabled: enabled && tenantId !== null,
		staleTime: tenantPermissionsQueryOptions.staleTime,
		refetchOnWindowFocus: false,
		select: toEffectivePermissions,
	});

	// Not applicable on this surface: never surface a cached tenant result.
	if (!enabled) {
		return { status: 'pending', can: NO_PERMISSIONS.can };
	}
	// Stale data wins over a failed refetch (session-stable, as before).
	if (query.isSuccess || query.data !== undefined) {
		return { status: 'ready', can: query.data.can };
	}
	if (query.isError) {
		return { status: 'error', can: NO_PERMISSIONS.can };
	}

	return { status: 'pending', can: NO_PERMISSIONS.can };
};
