import {
	createUntypedArray,
	createUntypedObject,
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
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	ApiResponse,
	BulkCreateTenantInvitationsForTenantAsStaffBody,
	BulkCreateTenantInvitationsForTenantAsStaffCreated,
	BulkRemoveTenantUsersBody,
	BulkRemoveTenantUsersResult,
	FindTenantUsersAsStaffResult,
	ReactivateTenantUserResult,
	SuspendTenantUserResult,
	TenantUserDetailsResult,
	TenantUserItem,
	TenantUserStatus,
	UpdateTenantUserAsStaffBody,
} from '@org/client-ts/models/index';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';
import { getUserDisplayName } from '@org/shared-ts/utils/user.utils';

import { staff } from './kit';
import { staffTenantsApi } from './staff-tenants';

export type StaffTenantUsersQueryVariables = {
	tenantId: string;
	q?: string;
	status?: string;
	/** Access level CSV (`full_access`, `standard`), filtered by the API. */
	access?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type StaffTenantInvitationInput = {
	email: string;
	roleIds: string[];
};

export type StaffTenantInvitationsBulkCreateInput = {
	tenantId: string;
	invitations: StaffTenantInvitationInput[];
};

export type StaffTenantInvitationBulkCreateFailedItem = {
	index: number | null;
	email: string | null;
	translationKey: string | null;
	/** A number the API names: the place limit (`limit`) or the roles limit read from its reason. */
	limit: number | null;
};

export type StaffTenantInvitationBulkCreateSummary = {
	succeededCount: number;
	failedCount: number;
	failedItems: StaffTenantInvitationBulkCreateFailedItem[];
};

export type StaffTenantUserRole = {
	id: string;
	name: string;
	isDefault: boolean;
	isFullAccess: boolean;
};

export type StaffTenantUserRow = {
	/** The global `User.Id` — matches `/staff/tenants/{tenantId}/users/{userId}`. Never use
	 * this for tenant-role membership operations (assign/unassign/resolve); those key by
	 * `userAccountId` below. */
	id: string;
	/** The tenant membership (`UserAccount.Id`) — matches the tenant-role assign/unassign
	 * toggle route's `{user_account_id}` and the batch resolve-assignment endpoint. Distinct
	 * from `id` above; never use `id` for these operations (step4b-review BLOCKER 1). */
	userAccountId: string;
	firstName: string | null;
	lastName: string | null;
	email: string;
	isFullAccess: boolean;
	/** The API's answer for this viewer (comfort; the API judges): may act on this member. */
	canBeChanged: boolean;
	/** The API's answer: a person with a staff account is edited through the staff routes only. */
	canBeEdited: boolean;
	roles: string[];
	/** The same roles with ids and kind: the drawer's prefill, and `displayRoleName`'s input. */
	roleItems: StaffTenantUserRole[];
	status: TenantUserStatus | null;
	avatarUrl: string | null;
	displayName: string;
};

export type StaffTenantUserDetailsQueryVariables = {
	tenantId: string;
	userId: string;
};

export type StaffTenantUserUpdateInput = {
	tenantId: string;
	userId: string;
	firstName?: string | null;
	lastName?: string | null;
	avatarUrl?: string | null;
};

export type StaffTenantUserRemoveInput = {
	tenantId: string;
	userId: string;
};

export type StaffTenantUserBulkRemoveInput = {
	tenantId: string;
	userIds: string[];
};

type StaffTenantUserBulkActionFailedItem = {
	userId: string | null;
	error: string | null;
};

export type StaffTenantUserBulkActionSummary = {
	succeededCount: number;
	failedCount: number;
	failedItems: StaffTenantUserBulkActionFailedItem[];
};

export type StaffTenantUserExportInput = {
	tenantId: string;
	q?: string;
	status?: string;
	ids?: string[];
	/** The viewer's language: French gets `;` between CSV columns. */
	language: SupportedLanguage;
};

export type StaffTenantUserDetails = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	isFullAccess: boolean;
	/** The API's answer for this viewer (comfort; the API judges): may act on this member. */
	canBeChanged: boolean;
	/** The API's answer: a person with a staff account is edited through the staff routes only. */
	canBeEdited: boolean;
	roles: string[];
	status: string | null;
	avatarUrl: string | null;
	tenantId: string | null;
	createdAt: Date | null;
	updatedAt: Date | null;
	displayName: string;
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

const normalizeDate = (value: Date | null | undefined): Date | null => {
	if (!(value instanceof Date) || Number.isNaN(value.valueOf())) {
		return null;
	}

	return value;
};

export const buildFindStaffTenantUsersQueryParameters = (
	variables: Omit<StaffTenantUsersQueryVariables, 'tenantId'>,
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
});

const buildBulkCreateStaffTenantInvitationsBody = (
	invitations: StaffTenantInvitationInput[],
): BulkCreateTenantInvitationsForTenantAsStaffBody => ({
	invitations: createUntypedArray(
		invitations.map((invitation) =>
			createUntypedObject({
				email: createUntypedString(invitation.email.trim()),
				roleIds: createUntypedArray(
					invitation.roleIds.map((roleId) => createUntypedString(roleId)),
				),
			}),
		),
	) as BulkCreateTenantInvitationsForTenantAsStaffBody['invitations'],
});

const TOO_MANY_ROLES_PROBLEM = 'too-many-roles-for-invitee';

/** The place limit the API sends, or, for the roles limit only, the number its reason names. */
const toFailedItemLimit = (
	item: NonNullable<
		BulkCreateTenantInvitationsForTenantAsStaffCreated['failedItems']
	>[number],
): number | null => {
	if (typeof item.limit === 'number') {
		return item.limit;
	}
	const digits =
		item.translationKey === TOO_MANY_ROLES_PROBLEM
			? /\d+/.exec(item.reason ?? '')?.[0]
			: undefined;

	return digits === undefined ? null : Number(digits);
};

export const toStaffTenantInvitationBulkCreateSummary = (
	result: BulkCreateTenantInvitationsForTenantAsStaffCreated | null | undefined,
): StaffTenantInvitationBulkCreateSummary => ({
	succeededCount: result?.succeededCount ?? 0,
	failedCount: result?.failedCount ?? 0,
	failedItems: (result?.failedItems ?? []).map((item) => ({
		index:
			typeof item.index === 'number' && Number.isInteger(item.index)
				? item.index
				: null,
		email: normalizeNullableString(item.email),
		translationKey: normalizeNullableString(item.translationKey),
		limit: toFailedItemLimit(item),
	})),
});

const buildUpdateStaffTenantUserBody = (
	input: Omit<StaffTenantUserUpdateInput, 'tenantId' | 'userId'>,
): UpdateTenantUserAsStaffBody => {
	const body: UpdateTenantUserAsStaffBody = {};
	const firstName = normalizeUpdateStringField(input.firstName);
	const lastName = normalizeUpdateStringField(input.lastName);
	const avatarUrl = normalizeUpdateStringField(input.avatarUrl);

	if (firstName !== undefined) {
		body.firstName =
			firstName === null
				? null
				: (createUntypedString(firstName) as typeof body.firstName);
	}

	if (lastName !== undefined) {
		body.lastName =
			lastName === null
				? null
				: (createUntypedString(lastName) as typeof body.lastName);
	}

	if (avatarUrl !== undefined) {
		body.avatarUrl =
			avatarUrl === null
				? null
				: (createUntypedString(
						toRootRelativeApiFileUrl(avatarUrl),
					) as typeof body.avatarUrl);
	}

	return body;
};

const buildBulkRemoveStaffTenantUsersBody = (
	userIds: string[],
): BulkRemoveTenantUsersBody => ({
	userIds: createUntypedArray(
		userIds.map((userId) => createUntypedString(userId)),
	) as BulkRemoveTenantUsersBody['userIds'],
});

const buildExportStaffTenantUsersQueryParameters = (
	variables: Omit<StaffTenantUserExportInput, 'tenantId'>,
) => ({
	q: normalizeString(variables.q),
	status: normalizeString(variables.status),
	ids:
		variables.ids && variables.ids.length > 0
			? variables.ids.join(',')
			: undefined,
	language: variables.language,
});

export const toStaffTenantUserBulkActionSummary = (
	result: BulkRemoveTenantUsersResult | null | undefined,
): StaffTenantUserBulkActionSummary => ({
	succeededCount: result?.succeededCount ?? 0,
	failedCount: result?.failedCount ?? 0,
	failedItems: (result?.failedItems ?? []).map((item) => ({
		userId: normalizeNullableString(item.userId?.toString()),
		error: normalizeNullableString(item.errorEscaped),
	})),
});

export const toStaffTenantUserRows = (
	items: TenantUserItem[] | null | undefined,
): StaffTenantUserRow[] => {
	const rows: StaffTenantUserRow[] = [];

	for (const item of items ?? []) {
		// Email is the required fallback identity `getUserDisplayName` reads when
		// no name is set — dropped rather than shown with a `'—'` placeholder
		// a staff admin can't distinguish from a legitimate value
		// (shell-r5-F3). A row missing either id is equally malformed — dropped
		// rather than silently mixing up identity domains (step4b-review
		// BLOCKER 1).
		const id = normalizeString(item.id?.toString());
		const userAccountId = normalizeString(item.userAccountId?.toString());
		const email = normalizeString(item.email);
		if (!id || !userAccountId || !email) {
			continue;
		}

		const firstName = normalizeNullableString(item.firstName);
		const lastName = normalizeNullableString(item.lastName);

		rows.push({
			id,
			userAccountId,
			firstName,
			lastName,
			email,
			isFullAccess: item.isFullAccess === true,
			canBeChanged: item.canBeChanged !== false,
			canBeEdited: item.canBeEdited !== false,
			roles: (item.roles ?? []).filter(
				(role): role is string => typeof role === 'string',
			),
			roleItems: (item.roleItems ?? []).map((role) => ({
				id: String(role.id),
				name: role.name ?? '',
				isDefault: role.isDefault === true,
				isFullAccess: role.isFullAccess === true,
			})),
			status: item.status ?? null,
			avatarUrl: normalizeNullableFileUrl(item.avatarUrl),
			displayName: getUserDisplayName({ firstName, lastName, email }),
		});
	}

	return rows;
};

export const toStaffTenantUserDetails = (
	result: TenantUserDetailsResult | null | undefined,
): StaffTenantUserDetails | null => {
	const id = normalizeString(result?.id?.toString());
	const email = normalizeString(result?.email);

	// A malformed payload (missing the required identity) is treated the same
	// as "not found" — never rendered with a `'—'` placeholder a staff admin
	// can't distinguish from a legitimate value (shell-r5-F3).
	if (!id || !email) {
		return null;
	}

	return {
		id,
		email,
		firstName: normalizeNullableString(result?.firstName),
		lastName: normalizeNullableString(result?.lastName),
		isFullAccess: result?.isFullAccess === true,
		canBeChanged: result?.canBeChanged !== false,
		canBeEdited: result?.canBeEdited !== false,
		roles: (result?.roles ?? []).filter(
			(role): role is string => typeof role === 'string',
		),
		status: normalizeNullableString(result?.status),
		avatarUrl: normalizeNullableFileUrl(result?.avatarUrl),
		tenantId: normalizeNullableString(result?.tenantId?.toString()),
		createdAt: normalizeDate(result?.createdAt),
		updatedAt: normalizeDate(result?.updatedAt),
		displayName: getUserDisplayName({
			firstName: normalizeNullableString(result?.firstName),
			lastName: normalizeNullableString(result?.lastName),
			email,
		}),
	};
};

/**
 * The `staff-tenant-users` family (#2766): its root is the `staff-tenants`
 * root plus `users`, so `invalidateAllStaffTenantScopes` reaches every leaf.
 * Each leaf declares its key, fetcher and feedback together; a cursor page is
 * its own cache entry, like every staff list.
 */
export const staffTenantUsersApi = router(
	[...staffTenantsApi.getKey(), 'users'],
	{
		list: staff.query<
			FindTenantUsersAsStaffResult,
			StaffTenantUsersQueryVariables
		>({
			resource: 'staff tenant users',
			fetch: (client, variables) =>
				client.staff.tenants.byTenantId(variables.tenantId).users.get({
					queryParameters: buildFindStaffTenantUsersQueryParameters(variables),
				}),
		}),
		detail: staff.query<
			TenantUserDetailsResult,
			StaffTenantUserDetailsQueryVariables
		>({
			resource: 'staff tenant user details',
			fetch: (client, { tenantId, userId }) =>
				client.staff.tenants.byTenantId(tenantId).users.byUserId(userId).get(),
		}),
		update: staff.mutation<
			TenantUserDetailsResult | undefined,
			StaffTenantUserUpdateInput
		>({
			run: (client, variables) =>
				client.staff.tenants
					.byTenantId(variables.tenantId)
					.users.byUserId(variables.userId)
					.patch(buildUpdateStaffTenantUserBody(variables)),
			meta: {
				successMessage: 'tenant-user-updated-success',
				validationHandledByForm: true,
			},
		}),
		suspend: staff.mutation<
			SuspendTenantUserResult | undefined,
			StaffTenantUserRemoveInput
		>({
			run: (client, variables) =>
				client.staff.tenants
					.byTenantId(variables.tenantId)
					.users.byUserId(variables.userId)
					.suspend.post(),
			meta: { successMessage: 'tenant-user-suspended-success' },
		}),
		reactivate: staff.mutation<
			ReactivateTenantUserResult | undefined,
			StaffTenantUserRemoveInput
		>({
			run: (client, variables) =>
				client.staff.tenants
					.byTenantId(variables.tenantId)
					.users.byUserId(variables.userId)
					.reactivate.post(),
			meta: { successMessage: 'tenant-user-reactivated-success' },
		}),
		remove: staff.mutation<ApiResponse | undefined, StaffTenantUserRemoveInput>(
			{
				run: (client, variables) =>
					client.staff.tenants
						.byTenantId(variables.tenantId)
						.users.byUserId(variables.userId)
						.delete(),
				meta: { successMessage: 'tenant-user-removed-success' },
			},
		),
		bulkRemove: staff.mutation<
			BulkRemoveTenantUsersResult | undefined,
			StaffTenantUserBulkRemoveInput
		>({
			run: (client, variables) =>
				client.staff.tenants
					.byTenantId(variables.tenantId)
					.users.bulkRemove.post(
						buildBulkRemoveStaffTenantUsersBody(variables.userIds),
					),
			meta: { silentSuccess: true, skipGlobalErrorHandler: true },
		}),
		bulkInvite: staff.mutation<
			BulkCreateTenantInvitationsForTenantAsStaffCreated | undefined,
			StaffTenantInvitationsBulkCreateInput
		>({
			run: (client, variables) =>
				client.staff.tenants
					.byTenantId(variables.tenantId)
					.users.invitations.bulk.post(
						buildBulkCreateStaffTenantInvitationsBody(variables.invitations),
					),
			meta: {
				silentSuccess: true,
				skipGlobalErrorHandler: true,
				validationHandledByForm: true,
			},
		}),
		export: staff.mutation<ArrayBuffer | undefined, StaffTenantUserExportInput>(
			{
				run: (client, variables) =>
					client.staff.tenants
						.byTenantId(variables.tenantId)
						.users.exportEscaped.get({
							queryParameters:
								buildExportStaffTenantUsersQueryParameters(variables),
						}),
				meta: { silentSuccess: true, skipGlobalErrorHandler: true },
			},
		),
	},
);

/** Invalidates the list and every user's details entry — both nest under
 * this family's root, so one prefix covers them. */
export const invalidateStaffTenantUsers = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) =>
	queryClient.invalidateQueries({
		queryKey: staffTenantUsersApi.getKey(),
	});

export const useBulkRemoveStaffTenantUsersMutation = () =>
	staffTenantUsersApi.bulkRemove.useMutation();

export const useExportStaffTenantUsersMutation = () =>
	staffTenantUsersApi.export.useMutation();

export const useStaffTenantUsersQuery = (
	variables: StaffTenantUsersQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantUsersApi.list.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useStaffTenantUserDetailsQuery = (
	variables: StaffTenantUserDetailsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantUsersApi.detail.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

/**
 * A breadcrumb `entity` crumb's `query`/`select` pair for the tenant-user
 * detail route — same query key as `useStaffTenantUserDetailsQuery`, so
 * TanStack Query dedupes and a cached name paints the crumb instantly.
 */
export const staffTenantUserCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffTenantUsersApi.detail.getKey({
		tenantId: params.tenantId,
		userId: params.userId,
	}),
	queryFn: async () =>
		staffTenantUsersApi.detail.fetcher({
			tenantId: params.tenantId,
			userId: params.userId,
		}),
});

export const selectStaffTenantUserCrumbName = (
	data: unknown,
): string | undefined =>
	toStaffTenantUserDetails(data as TenantUserDetailsResult | null | undefined)
		?.displayName;

export const useBulkInviteTenantUsersMutation = () =>
	staffTenantUsersApi.bulkInvite.useMutation();

export const useUpdateStaffTenantUserMutation = () =>
	staffTenantUsersApi.update.useMutation();

export const useSuspendStaffTenantUserMutation = () =>
	staffTenantUsersApi.suspend.useMutation();

export const useReactivateStaffTenantUserMutation = () =>
	staffTenantUsersApi.reactivate.useMutation();

export const useRemoveStaffTenantUserMutation = () =>
	staffTenantUsersApi.remove.useMutation();
