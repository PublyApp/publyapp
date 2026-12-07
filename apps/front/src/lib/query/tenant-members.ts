import type { QueryKey } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import { buildFindStaffTenantInvitationsQueryParameters } from '~/lib/query/staff-tenant-invitations';
import { buildFindStaffTenantUsersQueryParameters } from '~/lib/query/staff-tenant-users';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import { requireTenantId } from '@org/shared-ts/lib/query/create-hooks';

/** Tenant self-service members + pending invitations, using the staff row
 * shapes and the API cursor: the tenant comes from the client's `X-Tenant-Id`. */

/** Default page size; the shared cursor footer can change it per card. */
export const TENANT_MEMBERS_PAGE_SIZE = 50;

/** One sort shared by the cursor stack and the API calls, so a cursor is
 * never minted for one ordering and replayed against another. */
export const TENANT_MEMBERS_SORT = {
	sortId: 'created_at',
	sortOrder: 'desc',
} as const satisfies Pick<TenantMembersQueryVariables, 'sortId' | 'sortOrder'>;

export type TenantMembersQueryVariables = {
	tenantId: string | null;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

const TENANT_MEMBERS_QUERY_KEY = ['tenant', 'tenant-members'] as const;
const TENANT_INVITATIONS_QUERY_KEY = ['tenant', 'tenant-invitations'] as const;

/** Each cursor page is its own cache entry, like the staff lists: the route
 * loader warms the first page (no cursor) and the footer asks for the next. */
const toQueryKey = (
	key: readonly string[],
	{ tenantId, cursor, size, sortId, sortOrder }: TenantMembersQueryVariables,
): QueryKey => [...key, tenantId, { cursor, size, sortId, sortOrder }];

/** One fetcher shape for both lists: only the endpoint call, the parameter
 * builder and the empty-result message differ (Strategy as arguments). */
type TenantClient = ReturnType<
	ReturnType<typeof getClientManager>['getOrCreateClient']
>;

const makeTenantListFetcher =
	<TParams, TResult>(
		buildParameters: (variables: TenantMembersQueryVariables) => TParams,
		call: (
			client: TenantClient,
			queryParameters: TParams,
		) => Promise<TResult | undefined>,
		emptyMessage: string,
	) =>
	async (variables: TenantMembersQueryVariables) => {
		const client = getClientManager().getOrCreateClient(
			requireTenantId(variables.tenantId),
		);
		const result = await call(client, buildParameters(variables));

		if (!result) {
			throw new Error(emptyMessage);
		}

		return result;
	};

const withPageSize = (variables: TenantMembersQueryVariables) => ({
	cursor: variables.cursor,
	sortId: variables.sortId,
	sortOrder: variables.sortOrder,
	size: variables.size ?? TENANT_MEMBERS_PAGE_SIZE,
});

export const tenantMembersQueryOptions = {
	queryKey: (variables: TenantMembersQueryVariables): QueryKey =>
		toQueryKey(TENANT_MEMBERS_QUERY_KEY, variables),
	fetcher: makeTenantListFetcher(
		(variables) =>
			buildFindStaffTenantUsersQueryParameters(withPageSize(variables)),
		(client, queryParameters) => client.users.get({ queryParameters }),
		'tenant members result was empty',
	),
};

/** Pending only: the API defaults `status` to pending when it is omitted. */
export const tenantPendingInvitationsQueryOptions = {
	queryKey: (variables: TenantMembersQueryVariables): QueryKey =>
		toQueryKey(TENANT_INVITATIONS_QUERY_KEY, variables),
	fetcher: makeTenantListFetcher(
		(variables) =>
			buildFindStaffTenantInvitationsQueryParameters(withPageSize(variables)),
		(client, queryParameters) => client.invitations.get({ queryParameters }),
		'tenant pending invitations result was empty',
	),
};

export const useTenantMembersQuery = (variables: TenantMembersQueryVariables) =>
	useQuery({
		queryKey: tenantMembersQueryOptions.queryKey(variables),
		queryFn: () => tenantMembersQueryOptions.fetcher(variables),
		enabled: variables.tenantId !== null,
	});

export const useTenantPendingInvitationsQuery = (
	variables: TenantMembersQueryVariables,
) =>
	useQuery({
		queryKey: tenantPendingInvitationsQueryOptions.queryKey(variables),
		queryFn: () => tenantPendingInvitationsQueryOptions.fetcher(variables),
		enabled: variables.tenantId !== null,
	});
