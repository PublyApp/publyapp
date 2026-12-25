import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { useSelectedTenantId } from '~/lib/hooks/use-selected-tenant-id';
import { readSelectedTenantId } from '~/lib/session/selected-tenant-storage';

import type { GetUserTenantsForPickerResponse } from '@org/client-ts/models/index';
import { TenantStatusObject } from '@org/client-ts/models/index';
import type { TenantStatus } from '@org/client-ts/models/index';

import { tenantScope } from './kit';

export type TenantForPickerRow = {
	id: string;
	name: string | null;
	code: string | null;
	status: TenantStatus | null;
};

export type TenantsForPickerData = {
	tenants: TenantForPickerRow[];
	activeCount: number;
	totalCount: number;
	/** #258: every membership was removed because its tenant was soft-deleted
	 * — distinct situation from "never invited anywhere", surfaced verbatim in
	 * the portal empty state. */
	hasDeletedTenants: boolean;
	hasSuspendedTenants: boolean;
};

export const isActiveTenantForPicker = (
	tenant: Pick<TenantForPickerRow, 'status'>,
): boolean => tenant.status === TenantStatusObject.Active;

export const isSuspendedTenantForPicker = (
	tenant: Pick<TenantForPickerRow, 'status'>,
): boolean => tenant.status === TenantStatusObject.Suspended;

/**
 * Resolves the workspace tenant, mirroring the tenant portal shell
 * (`routes/authed/tenant.tsx`): `selectedTenantId` wins when it names an
 * ACTIVE tenant in the user's list; otherwise exactly one ACTIVE tenant
 * auto-resolves. A suspended sibling never forces a different pick.
 */
export const resolveWorkspaceTenant = (
	data: TenantsForPickerData,
	selectedTenantId: string | null,
): TenantForPickerRow | undefined => {
	if (selectedTenantId) {
		const selected = data.tenants.find(
			(tenant) =>
				tenant.id === selectedTenantId && isActiveTenantForPicker(tenant),
		);
		if (selected) {
			return selected;
		}
	}

	if (data.activeCount === 1) {
		return data.tenants.find(isActiveTenantForPicker);
	}

	return undefined;
};

/**
 * The tenant-scoped callers (e.g. the account role page) need the resolved
 * workspace tenant id to build a tenant-scoped API client. The shell already
 * resolved it before navigating here, so this re-derives the same tenant from
 * the (cached) picker query + the persisted selection.
 */
export type UseResolvedWorkspaceTenantIdOptions = {
	/**
	 * The underlying picker request authenticates with the TENANT session
	 * token only. Callers rendered outside the tenant scope (e.g. the shared
	 * authed shell, which spans staff surfaces too) MUST pass
	 * `enabled: false` there: an always-on fetch from a staff surface goes
	 * out without any usable token and its 401 trips the central
	 * logged-out-on-401 backstop (`handleAuthedQueryError`).
	 */
	enabled?: boolean;
};

export const useResolvedWorkspaceTenant = (
	options: UseResolvedWorkspaceTenantIdOptions = {},
): TenantForPickerRow | null => {
	const query = useTenantsForPickerQuery(options);
	// The tab's own selection, like the portal route.
	const [selectedTenantId] = useSelectedTenantId();

	// From the data, not the status: a failed background refresh keeps the last
	// list, and the workspace must not vanish under an open page.
	if (query.data === undefined) {
		return null;
	}
	return resolveWorkspaceTenant(query.data, selectedTenantId) ?? null;
};

export const useResolvedWorkspaceTenantId = (
	options: UseResolvedWorkspaceTenantIdOptions = {},
): string | null => useResolvedWorkspaceTenant(options)?.id ?? null;

const normalizeString = (value: string | null | undefined): string | null => {
	if (typeof value !== 'string') {
		return null;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return null;
};

export const toTenantsForPickerData = (
	result: GetUserTenantsForPickerResponse | null | undefined,
): TenantsForPickerData => {
	const rows: TenantForPickerRow[] = [];

	for (const item of result?.tenants ?? []) {
		const id = normalizeString(item.id?.toString() ?? undefined);
		if (!id) {
			continue;
		}

		rows.push({
			id,
			name: normalizeString(item.name),
			code: normalizeString(item.code),
			status: item.status ?? null,
		});
	}

	return {
		tenants: rows,
		activeCount: result?.activeCount ?? 0,
		totalCount: result?.totalCount ?? 0,
		hasDeletedTenants: result?.hasDeletedTenants ?? false,
		hasSuspendedTenants: result?.hasSuspendedTenants ?? false,
	};
};

/** The `tenants-for-picker` family (#2766): the memberships the signed-in user
 * may switch the workspace to, read with the tenant session token only. Scope
 * first, like every family, so the key is `['tenant', 'tenants-for-picker', …]`. */
export const tenantsForPickerApi = router(['tenant', 'tenants-for-picker'], {
	list: tenantScope.query<TenantsForPickerData>({
		fetch: async (client) =>
			toTenantsForPickerData(await client.auth.tenantsForPicker.get()),
	}),
});

export const useTenantsForPickerQuery = (options: { enabled?: boolean } = {}) =>
	tenantsForPickerApi.list.useQuery({ enabled: options.enabled });

/** Non-React tenant resolution for a route loader: the same picker rows and the
 * same persisted selection the page hook reads. `null` when the picker has not
 * loaded yet — a loader then warms nothing. */
export const resolveWorkspaceTenantIdFromCache = (
	queryClient: QueryClient,
): string | null => {
	const data = queryClient.getQueryData<TenantsForPickerData>(
		tenantsForPickerApi.list.getKey(),
	);
	if (data === undefined) {
		return null;
	}
	return resolveWorkspaceTenant(data, readSelectedTenantId())?.id ?? null;
};
