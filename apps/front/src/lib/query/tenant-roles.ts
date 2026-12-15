import { skipToken } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import {
	buildFindStaffTenantRolesQueryParameters,
	buildStaffTenantPermissionCatalogGroups,
	toStaffTenantRolePermissionKeys,
	toStaffTenantRoleRows,
} from '~/lib/query/staff-tenant-roles';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	FindTenantRolePermissionsAsStaffResult,
	FindTenantRolesAsStaffResult,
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

export type TenantRolesQueryVariables = {
	tenantId: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type TenantRolePermissionsQueryVariables = {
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
	roles: tenant.query<FindTenantRolesAsStaffResult, TenantRolesQueryVariables>({
		resource: 'tenant roles',
		fetch: (client, variables) =>
			client.roles.get({
				queryParameters: buildFindStaffTenantRolesQueryParameters({
					cursor: variables.cursor,
					sortId: variables.sortId,
					sortOrder: variables.sortOrder,
					size: variables.size ?? TENANT_ROLES_PAGE_SIZE,
				}),
			}),
	}),
	permissionKeys: tenant.query<
		FindTenantRolePermissionsAsStaffResult,
		TenantRolePermissionsQueryVariables
	>({
		resource: 'tenant role permissions',
		fetch: (client, variables) =>
			client.roles.byRoleId(variables.roleId).permissions.get(),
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

/** What a page passes while the workspace tenant may still be unresolved. */
type WithNullableTenant<T extends { tenantId: string }> = Omit<
	T,
	'tenantId'
> & { tenantId: string | null };

export const useTenantRolesQuery = ({
	tenantId,
	...rest
}: WithNullableTenant<TenantRolesQueryVariables>) =>
	tenantRolesApi.roles.useQuery({
		// `skipToken` until the tenant is resolved (no cache entry without one).
		variables: tenantId === null ? skipToken : { tenantId, ...rest },
		select: (page) => ({
			rows: toStaffTenantRoleRows(page.data),
			nextCursor: page.nextCursor ?? null,
		}),
	});

export const useTenantRolePermissionKeysQuery = ({
	tenantId,
	roleId,
}: WithNullableTenant<TenantRolePermissionsQueryVariables>) =>
	tenantRolesApi.permissionKeys.useQuery({
		variables: tenantId === null ? skipToken : { tenantId, roleId },
		// An object, not the bare array: a role with no grants is data, not « empty ».
		select: (result) => ({ keys: toStaffTenantRolePermissionKeys(result) }),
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
