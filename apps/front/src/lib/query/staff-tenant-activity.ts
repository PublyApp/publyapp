import { useQuery } from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type { ApiClient } from '@org/client-ts/apiClient';
import type {
	AuditLogListItem,
	FindTenantActivityForStaffResponse,
} from '@org/client-ts/models/index';
import { buildScopedQueryOptions } from '@org/shared-ts/lib/query/create-hooks';

export type TenantActivityQueryVariables = {
	tenantId: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

/** Deliberately its OWN row contract, not an alias of `StaffAuditLogRow`
 * (owner decision 2026-10-29). The tenant-activity and staff audit-log screens
 * call different endpoints, so one shared type would either force a change in
 * both places or silently hide the divergence when only one endpoint changes
 * shape. Both map `AuditLogListItem` today — the two names are the seams. */
export type TenantActivityRow = {
	id: string;
	action: string | null;
	userName: string | null;
	userEmail: string | null;
	ipAddress: string | null;
	targetId: string | null;
	createdAt: Date | null;
};

/** @internal Unscoped — `scopedKey('staff', …)` is the only way to build an
 * invalidation/removal key from this. */
export const STAFF_TENANT_ACTIVITY_QUERY_KEY = [
	'staff-tenant-activity',
] as const;

const normalizeString = (
	value: string | null | undefined,
): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return undefined;
};

const normalizeNullableString = (
	value: string | null | undefined,
): string | null => normalizeString(value) ?? null;

const normalizeDate = (value: Date | null | undefined): Date | null => {
	if (!(value instanceof Date) || Number.isNaN(value.valueOf())) {
		return null;
	}

	return value;
};

const isPositiveSafeInteger = (value: number | undefined): value is number =>
	typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

type TenantActivityQueryParameters = {
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	limit?: string;
};

export const buildTenantActivityQueryParameters = (
	variables: TenantActivityQueryVariables,
): TenantActivityQueryParameters => ({
	sortId: normalizeString(variables.sortId),
	sortOrder: variables.sortOrder,
	cursor: normalizeString(variables.cursor),
	limit: isPositiveSafeInteger(variables.size)
		? String(variables.size)
		: undefined,
});

export const toTenantActivityRows = (
	items: AuditLogListItem[] | null | undefined,
): TenantActivityRow[] => {
	const rows: TenantActivityRow[] = [];

	for (const item of items ?? []) {
		const id = normalizeString(item.id ?? undefined);
		if (!id) {
			continue;
		}

		rows.push({
			id,
			action: normalizeNullableString(item.action),
			userName: normalizeNullableString(item.userName),
			userEmail: normalizeNullableString(item.userEmail),
			ipAddress: normalizeNullableString(item.ipAddress),
			targetId: normalizeNullableString(item.targetId),
			createdAt: normalizeDate(item.createdAt),
		});
	}

	return rows;
};

export const tenantActivityQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindTenantActivityForStaffResponse,
	TenantActivityQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_TENANT_ACTIVITY_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.staff.tenants
				.byTenantId(variables.tenantId)
				.activity.get({
					queryParameters: buildTenantActivityQueryParameters(variables),
				});

			if (!result) {
				throw new Error('tenant activity result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useTenantActivityQuery = (
	variables: TenantActivityQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	useQuery({
		queryKey: tenantActivityQueryOptions.queryKey(variables),
		queryFn: () => tenantActivityQueryOptions.fetcher(variables),
		enabled: options?.enabled ?? true,
	});
