import {
	createUntypedArray,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import {
	normalizeNullableFileUrl,
	toRootRelativeApiFileUrl,
} from '~/lib/api-client/resolve-api-file-url';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

import type {
	ApiResponse,
	BulkStaffUserActionResult,
	FindStaffUsersResponse,
	GetStaffUserByIdResult,
	GetStaffUserRolesResult,
	StaffUserItem,
	UpdateStaffUserBody,
	UserStatus,
	UpdateStaffUserEmailBody,
	UpdateStaffUserRolesBody,
} from '@org/client-ts/models/index';
import { getUserDisplayName } from '@org/shared-ts/utils/user.utils';

import { staff } from './kit';
import { staffPermissionsApi } from './permissions-api';

/** The staff users table's query variables ARE the shared table search
 * contract (`~/lib/url-state/table-search-params`) — re-declaring the five
 * fields here is what let a fourth field drift in earlier. */
export type StaffUsersQueryVariables = TableSearchParams & {
	status?: string;
	/** Access level CSV (`full_access`, `standard`), filtered by the API. */
	access?: string;
	/** Viewer's IANA zone: « connected today » is their local day. Part of the
	 * query key, so a zone change refetches. */
	timeZone?: string;
};

export type StaffUserDetailsQueryVariables = {
	userId: string;
};

export type StaffUserRolesQueryVariables = {
	userId: string;
};

export type StaffUserRow = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	avatarUrl: string | null;
	isFullAccess: boolean;
	/** The API's answer: the viewer's rights reach this account (comfort; the API judges). */
	canBeChanged: boolean;
	roles: string[];
	status: UserStatus | null;
	displayName: string;
	/** Still-valid sessions of this member (list API, #2282). */
	openSessions: number;
	/** Most recent sign-in; null = never signed in. */
	lastSignInAt: Date | null;
	/** Who sent the accepted invitation; null = not invited. */
	invitedByName: string | null;
	/** When the account was created (« Membre depuis »). */
	createdAt: Date | null;
};

export type AssignedStaffRole = {
	id: string;
	name: string | undefined;
	description: string | null;
};

export type StaffUserDetails = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	avatarUrl: string | null;
	isFullAccess: boolean;
	canBeChanged: boolean;
	roles: string[];
	status: string | null;
	createdAt: Date | null;
	updatedAt: Date | null;
	displayName: string;
};

export type StaffUserUpdateInput = {
	userId: string;
	firstName?: string | null;
	lastName?: string | null;
	avatarUrl?: string | null;
};

export type StaffUserEmailUpdateInput = {
	userId: string;
	email?: string | null;
};

export type StaffUserRolesUpdateInput = {
	userId: string;
	roleIds: string[];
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

export const buildFindStaffUsersQueryParameters = (
	variables: StaffUsersQueryVariables,
) => ({
	...toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	status: normalizeString(variables.status),
	access: normalizeString(variables.access),
	timeZone: normalizeString(variables.timeZone),
});

export const toStaffUserRows = (
	items: StaffUserItem[] | null | undefined,
): StaffUserRow[] => {
	const rows: StaffUserRow[] = [];

	for (const item of items ?? []) {
		// Email is the required fallback identity `getUserDisplayName` reads when
		// no name is set — dropped rather than shown with a `'—'` placeholder
		// a staff admin can't distinguish from a legitimate value
		// (shell-r5-F3).
		const id = normalizeString(item.id ?? undefined);
		const email = normalizeString(item.email);
		if (!id || !email) {
			continue;
		}

		const firstName = normalizeNullableString(item.firstName);
		const lastName = normalizeNullableString(item.lastName);

		rows.push({
			id,
			email,
			firstName,
			lastName,
			avatarUrl: normalizeNullableFileUrl(item.avatarUrl),
			isFullAccess: item.isFullAccess === true,
			canBeChanged: item.canBeChanged === true,
			roles: (item.roles ?? []).filter(
				(role): role is string => typeof role === 'string',
			),
			status: item.status ?? null,
			displayName: getUserDisplayName({ firstName, lastName, email }),
			openSessions: item.openSessions ?? 0,
			lastSignInAt: item.lastSignInAt ?? null,
			invitedByName: normalizeNullableString(item.invitedByName),
			createdAt: item.createdAt ?? null,
		});
	}

	return rows;
};

export const toStaffUserDetails = (
	result: GetStaffUserByIdResult | null | undefined,
): StaffUserDetails | null => {
	const id = normalizeString(result?.id ?? undefined);
	const email = normalizeString(result?.email);

	// A malformed payload (missing the required identity) is treated the same
	// as "not found" — never rendered with a `'—'` placeholder a staff admin
	// can't distinguish from a legitimate value (shell-r5-F3).
	if (!id || !email) {
		return null;
	}

	const firstName = normalizeNullableString(result?.firstName);
	const lastName = normalizeNullableString(result?.lastName);

	return {
		id,
		email,
		firstName,
		lastName,
		avatarUrl: normalizeNullableFileUrl(result?.avatarUrl),
		isFullAccess: result?.isFullAccess === true,
		canBeChanged: result?.canBeChanged === true,
		roles: (result?.roles ?? []).filter(
			(role): role is string => typeof role === 'string',
		),
		status: result?.status ?? null,
		createdAt: normalizeDate(result?.createdAt),
		updatedAt: normalizeDate(result?.updatedAt),
		displayName: getUserDisplayName({ firstName, lastName, email }),
	};
};

export const toAssignedStaffRoles = (
	result: GetStaffUserRolesResult | null | undefined,
): AssignedStaffRole[] => {
	const roles: AssignedStaffRole[] = [];

	for (const item of result?.assignedRoles ?? []) {
		const id = normalizeString(
			typeof item.id === 'string' ? item.id : undefined,
		);

		if (!id) {
			continue;
		}

		roles.push({
			id,
			name: normalizeString(item.name),
			description: normalizeNullableString(item.description),
		});
	}

	return roles;
};

const normalizeUpdateStringField = (
	value: string | null | undefined,
): string | null | undefined => {
	if (value === undefined) {
		return undefined;
	}

	if (value === null) {
		return null;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return null;
};

const buildUpdateStaffUserBody = (
	input: StaffUserUpdateInput,
): Partial<UpdateStaffUserBody> => {
	const body: Partial<UpdateStaffUserBody> = {};
	const firstName = normalizeUpdateStringField(input.firstName);
	const lastName = normalizeUpdateStringField(input.lastName);
	const avatarUrl = normalizeUpdateStringField(input.avatarUrl);

	if (firstName !== undefined) {
		body.firstName = firstName === null ? null : createUntypedString(firstName);
	}

	if (lastName !== undefined) {
		body.lastName = lastName === null ? null : createUntypedString(lastName);
	}

	if (avatarUrl !== undefined) {
		body.avatarUrl =
			avatarUrl === null
				? null
				: createUntypedString(toRootRelativeApiFileUrl(avatarUrl));
	}

	return body;
};

const buildUpdateStaffUserEmailBody = (
	email: string | null,
): UpdateStaffUserEmailBody => ({
	email: email === null ? null : createUntypedString(email),
});

const buildUpdateStaffUserRolesBody = (
	input: StaffUserRolesUpdateInput,
): UpdateStaffUserRolesBody => ({
	roleIds: createUntypedArray(
		input.roleIds.map((roleId) => createUntypedString(roleId)),
	),
});

export type BulkStaffUserActionInput = {
	userIds: string[];
};

const buildBulkStaffUserIdsBody = (userIds: string[]) => ({
	userIds: createUntypedArray(userIds.map((id) => createUntypedString(id))),
});

/**
 * The `staff-users` family (#2766): the list, each user's details and assigned
 * roles, and every write to a user. `getKey()` — `['staff', 'staff-users']` — is
 * the one prefix `invalidateStaffUsers` invalidates, reaching the list (and the
 * team counter that shares its key), every details/roles entry.
 */
export const staffUsersApi = router(['staff', 'staff-users'], {
	list: staff.query<FindStaffUsersResponse, StaffUsersQueryVariables>({
		resource: 'staff users',
		fetch: (client, variables) =>
			client.staff.users.get({
				queryParameters: buildFindStaffUsersQueryParameters(variables),
			}),
	}),
	details: staff.query<GetStaffUserByIdResult, StaffUserDetailsQueryVariables>({
		resource: 'staff user details',
		fetch: (client, variables) =>
			client.staff.users.byUserId(variables.userId).get(),
	}),
	roles: staff.query<GetStaffUserRolesResult, StaffUserRolesQueryVariables>({
		resource: 'staff user roles',
		fetch: (client, variables) =>
			client.staff.users.byUserId(variables.userId).roles.get(),
	}),
	update: staff.mutation<
		GetStaffUserByIdResult | undefined,
		StaffUserUpdateInput
	>({
		run: (client, variables) =>
			client.staff.users
				.byUserId(variables.userId)
				.patch(buildUpdateStaffUserBody(variables)),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	updateEmail: staff.mutation<
		GetStaffUserByIdResult | undefined,
		StaffUserEmailUpdateInput
	>({
		run: (client, variables) =>
			client.staff.users
				.byUserId(variables.userId)
				.email.patch(
					buildUpdateStaffUserEmailBody(
						normalizeUpdateStringField(variables.email) ?? null,
					),
				),
		meta: {
			successMessage: 'staff-user-email-updated-success',
			validationHandledByForm: true,
		},
	}),
	updateRoles: staff.mutation<
		GetStaffUserByIdResult | undefined,
		StaffUserRolesUpdateInput
	>({
		run: (client, variables) =>
			client.staff.users
				.byUserId(variables.userId)
				.roles.put(buildUpdateStaffUserRolesBody(variables)),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	suspend: staff.mutation<
		GetStaffUserByIdResult | undefined,
		StaffUserDetailsQueryVariables
	>({
		run: (client, variables) =>
			client.staff.users.byUserId(variables.userId).suspend.post(),
		meta: { successMessage: 'staff-user-suspended-success' },
	}),
	reactivate: staff.mutation<
		GetStaffUserByIdResult | undefined,
		StaffUserDetailsQueryVariables
	>({
		run: (client, variables) =>
			client.staff.users.byUserId(variables.userId).reactivate.post(),
		meta: { successMessage: 'staff-user-reactivated-success' },
	}),
	remove: staff.mutation<
		ApiResponse | undefined,
		StaffUserDetailsQueryVariables
	>({
		run: (client, variables) =>
			client.staff.users.byUserId(variables.userId).delete(),
		meta: { successMessage: 'staff-user-deleted-success' },
	}),
	bulkSuspend: staff.mutation<
		BulkStaffUserActionResult | undefined,
		BulkStaffUserActionInput
	>({
		run: (client, variables) =>
			client.staff.users.bulkSuspend.post(
				buildBulkStaffUserIdsBody(variables.userIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	bulkReactivate: staff.mutation<
		BulkStaffUserActionResult | undefined,
		BulkStaffUserActionInput
	>({
		run: (client, variables) =>
			client.staff.users.bulkReactivate.post(
				buildBulkStaffUserIdsBody(variables.userIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	bulkDelete: staff.mutation<
		BulkStaffUserActionResult | undefined,
		BulkStaffUserActionInput
	>({
		run: (client, variables) =>
			client.staff.users.bulkDelete.post(
				buildBulkStaffUserIdsBody(variables.userIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
});

/** Invalidates the staff-users list, every user's details entry, and every
 * assigned-roles entry — all nest under `staffUsersApi.getKey()`, so one prefix
 * covers them. */
export const invalidateStaffUsers = async (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) => {
	// A role change may be the viewer's own: their rights are read again with it.
	void queryClient.invalidateQueries({
		queryKey: staffPermissionsApi.getKey(),
	});
	await queryClient.invalidateQueries({ queryKey: staffUsersApi.getKey() });
};

/** Removes a deleted user's details and assigned-roles entries from the cache
 * outright (rather than just invalidating them) so a stale fetch can't race the
 * navigation away from the now-404 route. */
export const removeStaffUserDetails = (queryClient: QueryClient) => {
	queryClient.removeQueries({ queryKey: staffUsersApi.details.getKey() });
	queryClient.removeQueries({ queryKey: staffUsersApi.roles.getKey() });
};

export const useStaffUsersQuery = (variables: StaffUsersQueryVariables) =>
	staffUsersApi.list.useQuery({ variables });

export const useStaffUserDetailsQuery = (
	variables: StaffUserDetailsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffUsersApi.details.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

/**
 * A breadcrumb `entity` crumb's `query`/`select` pair for the staff-user
 * detail route — same query key as `useStaffUserDetailsQuery`, so TanStack
 * Query dedupes and a cached name paints the crumb instantly.
 */
export const staffUserCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffUsersApi.details.getKey({ userId: params.userId }),
	// `fetcher`'s exposed type is `T | Promise<T>`; the async wrapper keeps
	// the crumb contract (`() => Promise<payload>`) while reading the same
	// declaration the page's detail query uses.
	queryFn: async () => staffUsersApi.details.fetcher({ userId: params.userId }),
});

export const selectStaffUserCrumbName = (data: unknown): string | undefined =>
	toStaffUserDetails(data as GetStaffUserByIdResult | null | undefined)
		?.displayName;

export const useStaffUserRolesQuery = (
	variables: StaffUserRolesQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffUsersApi.roles.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useUpdateStaffUserMutation = () =>
	staffUsersApi.update.useMutation();

export const useUpdateStaffUserEmailMutation = () =>
	staffUsersApi.updateEmail.useMutation();

export const useUpdateStaffUserRolesMutation = () =>
	staffUsersApi.updateRoles.useMutation();

export const useSuspendStaffUserMutation = () =>
	staffUsersApi.suspend.useMutation();

export const useReactivateStaffUserMutation = () =>
	staffUsersApi.reactivate.useMutation();

export const useDeleteStaffUserMutation = () =>
	staffUsersApi.remove.useMutation();

export const useBulkSuspendStaffUsersMutation = () =>
	staffUsersApi.bulkSuspend.useMutation();

export const useBulkReactivateStaffUsersMutation = () =>
	staffUsersApi.bulkReactivate.useMutation();

export const useBulkDeleteStaffUsersMutation = () =>
	staffUsersApi.bulkDelete.useMutation();
