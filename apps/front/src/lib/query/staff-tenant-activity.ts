import { router } from 'react-query-kit';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	AuditLogListItem,
	FindTenantActivityForStaffResponse,
} from '@org/client-ts/models/index';

import { staff } from './kit';

type TenantActivityQueryVariables = {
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

type TenantActivityQueryParameters = {
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	limit?: string;
};

const buildTenantActivityQueryParameters = (
	variables: TenantActivityQueryVariables,
): TenantActivityQueryParameters =>
	toListQueryParameters({
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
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

/** The `staff-tenant-activity` family (#2766): one tenant's audit feed, read
 * through the staff session's client. It keeps its own root instead of nesting
 * under `['staff','staff-tenants']` so `invalidateAllStaffTenantScopes` keeps
 * exactly its current reach. */
export const staffTenantActivityApi = router(
	['staff', 'staff-tenant-activity'],
	{
		activity: staff.query<
			FindTenantActivityForStaffResponse,
			TenantActivityQueryVariables
		>({
			resource: 'tenant activity',
			fetch: (client, variables) =>
				client.staff.tenants.byTenantId(variables.tenantId).activity.get({
					queryParameters: buildTenantActivityQueryParameters(variables),
				}),
		}),
	},
);

export const useTenantActivityQuery = (
	variables: TenantActivityQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantActivityApi.activity.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});
