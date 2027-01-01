import {
	createUntypedArray,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { normalizeNullableFileUrl } from '~/lib/api-client/resolve-api-file-url';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import { invalidateStaffRoles, staffRolesApi } from '~/lib/query/staff-roles';
import { invalidateStaffUsers } from '~/lib/query/staff-users';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	BulkStaffRoleUserAssignActionResult,
	BulkStaffRoleUserUnassignActionResult,
	FindStaffRoleUsersResult,
	ResolveStaffRoleUserAssignmentsResult,
	UserStatus,
	StaffRoleUserItem,
} from '@org/client-ts/models/index';

import { staff } from './kit';

export type StaffRoleUsersQueryVariables = {
	roleId: string;
	q?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	pageIndex?: number;
	size?: number;
};

export type StaffRoleUserRow = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	avatarUrl: string | null;
	status: UserStatus | null;
	/** The API's answer for this viewer (comfort; the API judges): may take a role from this person. */
	canBeChanged: boolean;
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
): string | null => {
	return normalizeString(value) ?? null;
};

export const toStaffRoleUserRows = (
	items: StaffRoleUserItem[] | null | undefined,
): StaffRoleUserRow[] => {
	const rows: StaffRoleUserRow[] = [];

	for (const item of items ?? []) {
		const id = normalizeString(item.id ?? undefined);
		if (!id) {
			continue;
		}

		rows.push({
			id,
			email: normalizeString(item.email) ?? '',
			firstName: normalizeNullableString(item.firstName),
			lastName: normalizeNullableString(item.lastName),
			avatarUrl: normalizeNullableFileUrl(item.avatarUrl),
			status: item.status ?? null,
			canBeChanged: item.canBeChanged !== false,
		});
	}

	return rows;
};

export const buildStaffRoleUsersRequestQuery = (
	variables: Omit<StaffRoleUsersQueryVariables, 'roleId'>,
) =>
	toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'page', pageIndex: variables.pageIndex },
	});

export type BulkUnassignStaffRoleUsersInput = {
	roleId: string;
	userIds: string[];
};

export type BulkAssignStaffRoleUsersInput = BulkUnassignStaffRoleUsersInput;

/**
 * The `staff-roles` family's member leaves (#2766): the role's member list and
 * the bulk assign/unassign writes. They share `staffRolesApi`'s root, so
 * `invalidateStaffRoles` reaches the member list too; this module owns the
 * leaves whose requests live here.
 */
export type StaffRoleUserAssignmentsQueryVariables = {
	roleId: string;
	userIds: string[];
};

export const toStaffRoleAssignedIds = (
	result: ResolveStaffRoleUserAssignmentsResult | null | undefined,
): Set<string> => {
	const assigned = new Set<string>();
	for (const item of result?.assignments ?? []) {
		const userId = normalizeString(item.userId?.toString());
		if (userId && item.isAssigned === true) {
			assigned.add(userId);
		}
	}
	return assigned;
};

export const staffRoleUsersApi = router(staffRolesApi.getKey(), {
	users: staff.query<FindStaffRoleUsersResult, StaffRoleUsersQueryVariables>({
		resource: 'staff role users',
		fetch: (client, variables) =>
			client.staff.roles.byRoleId(variables.roleId).users.get({
				queryParameters: buildStaffRoleUsersRequestQuery(variables),
			}),
	}),
	// A POST on the wire, a read here: the add panel greys who already holds the role.
	assignments: staff.query<
		ResolveStaffRoleUserAssignmentsResult,
		StaffRoleUserAssignmentsQueryVariables
	>({
		resource: 'staff role user assignments',
		fetch: (client, { roleId, userIds }) =>
			client.staff.roles.byRoleId(roleId).users.assignmentResolution.post({
				userIds: createUntypedArray(
					userIds.map((id) => createUntypedString(id)),
				),
			}),
	}),
	bulkUnassignUsers: staff.mutation<
		BulkStaffRoleUserUnassignActionResult | undefined,
		BulkUnassignStaffRoleUsersInput
	>({
		run: (client, variables) =>
			client.staff.roles.byRoleId(variables.roleId).users.unassign.post({
				userIds: createUntypedArray(
					variables.userIds.map((id) => createUntypedString(id)),
				),
			}),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	bulkAssignUsers: staff.mutation<
		BulkStaffRoleUserAssignActionResult | undefined,
		BulkAssignStaffRoleUsersInput
	>({
		run: (client, variables) =>
			client.staff.roles.byRoleId(variables.roleId).users.assign.post({
				userIds: createUntypedArray(
					variables.userIds.map((id) => createUntypedString(id)),
				),
			}),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
});

export const useStaffRoleUsersQuery = (
	variables: StaffRoleUsersQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffRoleUsersApi.users.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

// Invalidates the nested role-users list family (['staff', 'staff-roles',
// 'users', …]) — the unassign mutation changes which rows appear in this list,
// so it MUST cover the list family (and, through the same prefix, the nested
// row's line). This is the "Mutation Invalidation Coherence" (#359) requirement
// for a list-membership mutation; see the guard test for the coverage proof.
export const invalidateStaffRoleUsers = (queryClient: QueryClient) =>
	queryClient.invalidateQueries({
		queryKey: staffRoleUsersApi.users.getKey(),
	});

export const useBulkUnassignStaffRoleUsersMutation = () => {
	const queryClient = useQueryClient();

	return staffRoleUsersApi.bulkUnassignUsers.useMutation({
		onSuccess: () => {
			void invalidateStaffRoleUsers(queryClient);
			// The staff users list shows each person's role pills.
			void invalidateStaffUsers(queryClient);
		},
	});
};

// Assigning changes the role's members, its member counts (roles list) and
// each member's role pills / per-role counts (staff users list).
export const useBulkAssignStaffRoleUsersMutation = () => {
	const queryClient = useQueryClient();

	return staffRoleUsersApi.bulkAssignUsers.useMutation({
		onSuccess: () => {
			void invalidateStaffRoles(queryClient);
			void invalidateStaffUsers(queryClient);
		},
	});
};
