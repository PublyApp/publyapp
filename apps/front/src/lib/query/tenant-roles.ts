import { keepPreviousData, skipToken } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import {
	type StaffTenantRoleRow,
	buildFindStaffTenantRolesQueryParameters,
	buildStaffTenantPermissionCatalogGroups,
	toStaffTenantRolePermissionKeys,
	toStaffTenantRoleRows,
} from '~/lib/query/staff-tenant-roles';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	FindTenantRolesForTenantResult,
	GetTenantRoleForTenantResponse,
	TenantRoleForTenantItem,
} from '@org/client-ts/models/index';
import type { CatalogGetResponse } from '@org/client-ts/permissions/catalog/index';

import { tenant } from './kit';

/** Tenant self-service roles (read-only): the list, one role's granted keys
 * and the permission catalog, all through the client of the workspace tenant
 * (`X-Tenant-Id`), gated server-side by `roles.view`. */

/** Default page size; the shared cursor footer can change it. */
export const TENANT_ROLES_PAGE_SIZE = 50;

/** One sort shared by the cursor stack and the API calls, so a cursor is
 * never minted for one ordering and replayed against another. */
export const TENANT_ROLES_SORT = {
	sortId: 'created_at',
	sortOrder: 'desc',
} as const satisfies Pick<TenantRolesQueryVariables, 'sortId' | 'sortOrder'>;

/** Page size of the role picker's search. */
export const TENANT_ROLE_PICKER_PAGE_SIZE = 20;

export type TenantRolesQueryVariables = {
	tenantId: string;
	/** Server-side name search (`GET /roles?q=`). */
	q?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type TenantRoleQueryVariables = {
	tenantId: string;
	roleId: string;
};

export type TenantPermissionCatalogQueryVariables = {
	tenantId: string;
	language?: string;
};

/**
 * The `tenant-roles` family: each cursor page of the list is its own cache
 * entry, like the members lists (the loader warms the first page).
 */
export const tenantRolesApi = router(['tenant', 'tenant-roles'], {
	roles: tenant.query<
		FindTenantRolesForTenantResult,
		TenantRolesQueryVariables
	>({
		resource: 'tenant roles',
		fetch: (client, variables) =>
			client.roles.get({
				queryParameters: buildFindStaffTenantRolesQueryParameters({
					q: variables.q,
					cursor: variables.cursor,
					sortId: variables.sortId,
					sortOrder: variables.sortOrder,
					size: variables.size ?? TENANT_ROLES_PAGE_SIZE,
				}),
			}),
	}),
	/** One role with its stored permission keys (`GET /roles/{roleId}`). */
	role: tenant.query<GetTenantRoleForTenantResponse, TenantRoleQueryVariables>({
		resource: 'tenant role',
		fetch: (client, variables) => client.roles.byRoleId(variables.roleId).get(),
	}),
	catalog: tenant.query<
		CatalogGetResponse,
		TenantPermissionCatalogQueryVariables
	>({
		resource: 'tenant permission catalog',
		fetch: (client, variables) =>
			client.permissions.catalog.get({
				queryParameters: { language: variables.language },
			}),
	}),
});

/** The picker's first page variables, warmed by the route loader. */
export const tenantRolePickerVariables = (tenantId: string) => ({
	tenantId,
	sortId: 'name',
	sortOrder: 'asc' as const,
	size: TENANT_ROLE_PICKER_PAGE_SIZE,
});

/** What a page passes while the workspace tenant may still be unresolved. */
type WithNullableTenant<T extends { tenantId: string }> = Omit<
	T,
	'tenantId'
> & { tenantId: string | null };

/** A role row of the tenant list: `mayGive` is the API's verdict on whether the
 * current member may give it (false when missing, the API still checks). */
export type TenantRoleRow = StaffTenantRoleRow & { mayGive: boolean };

export const toTenantRoleRows = (
	items: TenantRoleForTenantItem[] | null | undefined,
): TenantRoleRow[] => {
	const mayGiveById = new Map(
		(items ?? []).map((item) => [item.id?.toString(), item.mayGive === true]),
	);

	return toStaffTenantRoleRows(items).map((row) => ({
		...row,
		mayGive: mayGiveById.get(row.id) === true,
	}));
};

const selectRolePage = (page: FindTenantRolesForTenantResult) => ({
	rows: toTenantRoleRows(page.data),
	nextCursor: page.nextCursor ?? null,
});

export const useTenantRolesQuery = ({
	tenantId,
	...rest
}: WithNullableTenant<TenantRolesQueryVariables>) =>
	tenantRolesApi.roles.useQuery({
		// `skipToken` until the tenant is resolved (no cache entry without one).
		variables: tenantId === null ? skipToken : { tenantId, ...rest },
		select: selectRolePage,
	});

/** One page of the picker's search (the previous page stays while the next loads). */
export const useTenantRolePickerQuery = ({
	tenantId,
	...rest
}: WithNullableTenant<TenantRolesQueryVariables>) =>
	tenantRolesApi.roles.useQuery({
		variables: tenantId === null ? skipToken : { tenantId, ...rest },
		placeholderData: keepPreviousData,
		select: selectRolePage,
	});

export const useTenantRoleQuery = ({
	tenantId,
	roleId,
}: WithNullableTenant<TenantRoleQueryVariables>) =>
	tenantRolesApi.role.useQuery({
		variables: tenantId === null ? skipToken : { tenantId, roleId },
		select: (result) => ({
			// `toStaffTenantRoleRows` drops a malformed role: null, never a blank one.
			role: toStaffTenantRoleRows(result.role ? [result.role] : [])[0] ?? null,
			keys: toStaffTenantRolePermissionKeys(result),
		}),
	});

export const useTenantPermissionCatalogQuery = ({
	tenantId,
	language,
}: WithNullableTenant<TenantPermissionCatalogQueryVariables>) =>
	tenantRolesApi.catalog.useQuery({
		variables: tenantId === null ? skipToken : { tenantId, language },
		select: (catalog) =>
			buildStaffTenantPermissionCatalogGroups(catalog.additionalData),
	});
