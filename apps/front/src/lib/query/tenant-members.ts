import { skipToken } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { buildFindStaffTenantInvitationsQueryParameters } from '~/lib/query/staff-tenant-invitations';
import { buildFindStaffTenantUsersQueryParameters } from '~/lib/query/staff-tenant-users';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	FindInvitationsForTenantAsStaffResult,
	FindTenantUsersAsStaffResult,
} from '@org/client-ts/models/index';

import { tenant } from './kit';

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
	tenantId: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

const withPageSize = (variables: TenantMembersQueryVariables) => ({
	cursor: variables.cursor,
	sortId: variables.sortId,
	sortOrder: variables.sortOrder,
	size: variables.size ?? TENANT_MEMBERS_PAGE_SIZE,
});

/**
 * The `tenant-members` family (#2766): both lists read through the client of
 * the tenant the variables name. Each cursor page is its own cache entry, like
 * the staff lists: the route loader warms the first page (no cursor) and the
 * footer asks for the next.
 */
export const tenantMembersApi = router(['tenant', 'tenant-members'], {
	members: tenant.query<
		FindTenantUsersAsStaffResult,
		TenantMembersQueryVariables
	>({
		resource: 'tenant members',
		fetch: (client, variables) =>
			client.users.get({
				queryParameters: buildFindStaffTenantUsersQueryParameters(
					withPageSize(variables),
				),
			}),
	}),
	/** Pending only: the API defaults `status` to pending when it is omitted. */
	invitations: tenant.query<
		FindInvitationsForTenantAsStaffResult,
		TenantMembersQueryVariables
	>({
		resource: 'tenant pending invitations',
		fetch: (client, variables) =>
			client.invitations.get({
				queryParameters: buildFindStaffTenantInvitationsQueryParameters(
					withPageSize(variables),
				),
			}),
	}),
});

/** What a page passes while the workspace tenant may still be unresolved. */
type TenantMembersQueryInput = Omit<TenantMembersQueryVariables, 'tenantId'> & {
	tenantId: string | null;
};

/** `skipToken` until the tenant is resolved (no cache entry without one). */
const toVariables = ({
	tenantId,
	...rest
}: TenantMembersQueryInput): TenantMembersQueryVariables | typeof skipToken =>
	tenantId === null ? skipToken : { tenantId, ...rest };

export const useTenantMembersQuery = (input: TenantMembersQueryInput) =>
	tenantMembersApi.members.useQuery({ variables: toVariables(input) });

export const useTenantPendingInvitationsQuery = (
	input: TenantMembersQueryInput,
) => tenantMembersApi.invitations.useQuery({ variables: toVariables(input) });
