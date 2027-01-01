import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import type { StaffTenantUserRole } from '~/lib/query/staff-tenant-users';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	ApiResponse,
	FindInvitationsForTenantAsStaffResult,
	InvitationEffectiveStatus,
	StaffTenantInvitationListItem,
} from '@org/client-ts/models/index';

import { staff } from './kit';
import { staffTenantsApi } from './staff-tenants';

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
	/** The API's answers for this viewer; null where it gave none. */
	canRevoke?: boolean | null;
	canSend?: boolean | null;
};

export type StaffTenantInvitationActionVariables = {
	tenantId: string;
	invitationId: string;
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
			canRevoke: item.canRevoke ?? null,
			canSend: item.canSend ?? null,
		});
	}

	return rows;
};

export const isStaffTenantInvitationRevocable = ({
	status,
	canRevoke,
}: Pick<StaffTenantInvitationRow, 'status' | 'canRevoke'>): boolean =>
	normalizeStatusToken(status) === 'pending' && canRevoke !== false;

/**
 * The `staff-tenant-invitations` family (#2766): its root is the
 * `staff-tenants` root plus `invitations`, so
 * `invalidateAllStaffTenantScopes` reaches it.
 */
export const staffTenantInvitationsApi = router(
	[...staffTenantsApi.getKey(), 'invitations'],
	{
		list: staff.query<
			FindInvitationsForTenantAsStaffResult,
			StaffTenantInvitationsQueryVariables
		>({
			resource: 'staff tenant invitations',
			fetch: (client, variables) =>
				client.staff.tenants.byTenantId(variables.tenantId).invitations.get({
					queryParameters:
						buildFindStaffTenantInvitationsQueryParameters(variables),
				}),
		}),
		revoke: staff.mutation<
			ApiResponse | undefined,
			StaffTenantInvitationActionVariables
		>({
			run: (client, variables) =>
				client.staff.tenants
					.byTenantId(variables.tenantId)
					.invitations.byInvitationId(variables.invitationId)
					.delete(),
			meta: { successMessage: 'revoke-invitation-success' },
		}),
	},
);

export const invalidateStaffTenantInvitations = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) =>
	queryClient.invalidateQueries({
		queryKey: staffTenantInvitationsApi.getKey(),
	});

export const useStaffTenantInvitationsQuery = (
	variables: StaffTenantInvitationsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantInvitationsApi.list.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useRevokeStaffTenantInvitationMutation = () =>
	staffTenantInvitationsApi.revoke.useMutation();
