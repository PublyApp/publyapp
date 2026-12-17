import type { QueryClient } from '@tanstack/react-query';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import type { StaffTenantUserRole } from '~/lib/query/staff-tenant-users';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type { ApiClient } from '@org/client-ts/apiClient';
import type {
	ApiResponse,
	FindInvitationsForTenantAsStaffResult,
	InvitationEffectiveStatus,
	StaffTenantInvitationListItem,
} from '@org/client-ts/models/index';
import {
	buildScopedMutationOptions,
	buildScopedQueryOptions,
	scopedKey,
} from '@org/shared-ts/lib/query/create-hooks';

export type StaffTenantInvitationsQueryVariables = {
	tenantId: string;
	q?: string;
	status?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type StaffTenantInvitationRow = {
	id: string;
	email: string;
	status: InvitationEffectiveStatus | null;
	scope: string | null;
	roleName: string | null;
	roles: StaffTenantUserRole[];
	roleNames: string[];
	invitedByName: string;
	acceptedAt: Date | null;
	createdAt: Date | null;
	expiresAt: Date | null;
};

export type StaffTenantInvitationActionVariables = {
	tenantId: string;
	invitationId: string;
};

/** @internal Unscoped — `scopedKey('staff', …)` is the only way to build an
 * invalidation key from this; use `invalidateStaffTenantInvitations`. */
export const STAFF_TENANT_INVITATIONS_QUERY_KEY = [
	'staff-tenants',
	'invitations',
] as const;

export const invalidateStaffTenantInvitations = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) =>
	queryClient.invalidateQueries({
		queryKey: scopedKey('staff', STAFF_TENANT_INVITATIONS_QUERY_KEY),
	});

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

const normalizeStatusToken = (
	value: string | null | undefined,
): string | undefined => {
	const normalized = normalizeString(value);
	return normalized?.toLowerCase();
};

const normalizeRoles = (
	roles: StaffTenantInvitationListItem['roles'],
): StaffTenantInvitationRow['roles'] => {
	const normalizedRoles: StaffTenantInvitationRow['roles'] = [];
	const seenIds = new Set<string>();

	for (const role of roles ?? []) {
		const id = normalizeString(role.id?.toString());
		const name = normalizeString(role.name);
		if (!id || !name || seenIds.has(id)) {
			continue;
		}

		normalizedRoles.push({
			id,
			name,
			isFullAccess: role.isFullAccess === true,
			isDefault: role.isDefault === true,
		});
		seenIds.add(id);
	}

	return normalizedRoles;
};

export const buildFindStaffTenantInvitationsQueryParameters = (
	variables: Omit<StaffTenantInvitationsQueryVariables, 'tenantId'>,
) => ({
	...toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	status: normalizeString(variables.status),
});

export const toStaffTenantInvitationRows = (
	items: StaffTenantInvitationListItem[] | null | undefined,
): StaffTenantInvitationRow[] => {
	const rows: StaffTenantInvitationRow[] = [];

	for (const item of items ?? []) {
		// Required identities a staff admin reads as real data — a malformed
		// or forward-incompatible payload missing one is dropped rather than
		// shown with a `'—'` placeholder a staff admin can't distinguish from
		// a legitimate value (shell-r5-F3).
		const id = normalizeString(item.id?.toString());
		const email = normalizeString(item.email);
		const roleName = normalizeNullableString(item.roleName);
		const invitedByName = normalizeString(item.invitedByName);
		if (!id || !email || !invitedByName) {
			continue;
		}

		rows.push({
			id,
			email,
			status: item.status ?? null,
			scope: normalizeNullableString(item.scope),
			roleName,
			roles: normalizeRoles(item.roles),
			roleNames: (item.roles ?? [])
				.map((role) => normalizeString(role.name))
				.filter((name): name is string => Boolean(name)),
			invitedByName,
			acceptedAt: item.acceptedAt ?? null,
			createdAt: item.createdAt ?? null,
			expiresAt: item.expiresAt ?? null,
		});
	}

	return rows;
};

export const isStaffTenantInvitationRevocable = ({
	status,
}: Pick<StaffTenantInvitationRow, 'status'>): boolean =>
	normalizeStatusToken(status) === 'pending';

export const staffTenantInvitationsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindInvitationsForTenantAsStaffResult,
	StaffTenantInvitationsQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_TENANT_INVITATIONS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.staff.tenants
				.byTenantId(variables.tenantId)
				.invitations.get({
					queryParameters:
						buildFindStaffTenantInvitationsQueryParameters(variables),
				});

			if (!result) {
				throw new Error('staff tenant invitations result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

const revokeStaffTenantInvitationMutationOptions = buildScopedMutationOptions<
	ApiClient,
	ApiResponse | undefined,
	StaffTenantInvitationActionVariables
>(
	'staff',
	{
		mutationKeyFn: () => ['staff-tenants', 'invitations', 'revoke'],
		mutationFn: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.invitations.byInvitationId(variables.invitationId)
				.delete(),
		meta: { successMessage: 'revoke-invitation-success' },
	},
	{ clientAccessor: getClientManager() },
);

export const useStaffTenantInvitationsQuery = (
	variables: StaffTenantInvitationsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	useQuery({
		queryKey: staffTenantInvitationsQueryOptions.queryKey(variables),
		queryFn: () => staffTenantInvitationsQueryOptions.fetcher(variables),
		enabled: options?.enabled ?? true,
	});

export const useRevokeStaffTenantInvitationMutation = () =>
	useMutation(revokeStaffTenantInvitationMutationOptions);
