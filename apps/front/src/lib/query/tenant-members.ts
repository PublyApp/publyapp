import {
	createUntypedArray,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import { skipToken, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { buildFindStaffTenantInvitationsQueryParameters } from '~/lib/query/staff-tenant-invitations';
import { buildFindStaffTenantUsersQueryParameters } from '~/lib/query/staff-tenant-users';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	FindInvitationsForTenantAsStaffResult,
	InvitationCreatedForTenant,
	FindTenantUsersAsStaffResult,
	ReactivateTenantUserResult,
	ReplaceTenantUserRolesBody,
	SuspendTenantUserResult,
} from '@org/client-ts/models/index';
import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { tenant } from './kit';
import { tenantPermissionsApi } from './permissions-api';
import { tenantRolesApi } from './tenant-roles';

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

export type TenantMemberActionVariables = { tenantId: string; userId: string };

export type TenantInvitationActionVariables = {
	tenantId: string;
	invitationId: string;
};

export type TenantMemberRolesVariables = TenantMemberActionVariables & {
	roleIds: string[];
	/** The roles the editor opened with: the API refuses the save (409) if they moved since. */
	expectedRoleIds: string[];
};

export type TenantInviteVariables = {
	tenantId: string;
	email: string;
	roleIds: string[];
};

/** Refusals about the address: the invite drawer shows them on the e-mail field. */
export const INVITE_EMAIL_FAILURE_KEYS = [
	'user-already-member-of-tenant',
	'pending-invitation-exists',
	'user-has-staff-account',
	'tenant-seat-limit-reached',
] as const;

/** Refusals about the roles: told in plain words on the roles field. */
export const INVITE_ROLE_FAILURE_KEYS = [
	'not-found',
	'forbidden',
	'member-roles-owner-reserved',
	'too-many-roles-for-invitee',
	'cannot-give-role-with-unheld-permissions',
] as const;

export type TenantMembersQueryVariables = {
	tenantId: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

const toUntypedIds = (ids: string[]) =>
	createUntypedArray(ids.map((id) => createUntypedString(id))) as NonNullable<
		ReplaceTenantUserRolesBody['roleIds']
	>;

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
	/** The drawer's form shows the 422 and the address/role refusals; others toast. */
	invite: tenant.mutation<
		InvitationCreatedForTenant | undefined,
		TenantInviteVariables
	>({
		run: (client, { email, roleIds }) =>
			client.users.invite.post({
				email: createUntypedString(email.trim()),
				roleIds:
					roleIds.length > 0
						? createUntypedArray(roleIds.map((id) => createUntypedString(id)))
						: undefined,
			}),
		meta: {
			successMessage: 'invitation-sent-success',
			validationHandledByForm: true,
			silentFailureKeys: [
				...INVITE_EMAIL_FAILURE_KEYS,
				...INVITE_ROLE_FAILURE_KEYS,
			],
		},
	}),
	/** Success toasts come from `meta.successMessage`, failures from the
	 * MutationCache (the API cause, translated from its response key). */
	suspend: tenant.mutation<
		SuspendTenantUserResult | undefined,
		TenantMemberActionVariables
	>({
		run: (client, { userId }) => client.users.byUserId(userId).suspend.post(),
		meta: { successMessage: 'tenant-user-suspended-success' },
	}),
	reactivate: tenant.mutation<
		ReactivateTenantUserResult | undefined,
		TenantMemberActionVariables
	>({
		run: (client, { userId }) =>
			client.users.byUserId(userId).reactivate.post(),
		meta: { successMessage: 'tenant-user-reactivated-success' },
	}),
	/** The member's whole new role set; every refusal (roles changed meanwhile,
	 * Owner role reserved, ...) is toasted with its own plain sentence by the MutationCache. */
	changeRoles: tenant.mutation<void, TenantMemberRolesVariables>({
		run: (client, { userId, roleIds, expectedRoleIds }) =>
			client.users.byUserId(userId).roles.put({
				roleIds: toUntypedIds(roleIds),
				expectedRoleIds: toUntypedIds(expectedRoleIds),
			}),
		meta: {
			successMessage: 'tenant-user-roles-changed-success',
			silentFailureKeys: ['cannot-give-role-with-unheld-permissions'],
		},
	}),
	/** Cancel a pending invitation; resend its e-mail (refusals toasted with their cause). */
	revokeInvitation: tenant.mutation<unknown, TenantInvitationActionVariables>({
		run: (client, { invitationId }) =>
			client.invitations.byInvitationId(invitationId).delete(),
		meta: { successMessage: 'tenant-invitation-cancelled-success' },
	}),
	resendInvitation: tenant.mutation<unknown, TenantInvitationActionVariables>({
		run: (client, { invitationId }) =>
			client.invitations.byInvitationId(invitationId).resend.post(),
		meta: { successMessage: 'resend-invitation-success' },
	}),
	remove: tenant.mutation<void, TenantMemberActionVariables>({
		run: (client, { userId }) => client.users.byUserId(userId).delete(),
		meta: { successMessage: 'tenant-user-removed-success' },
	}),
});

/** A member's status or membership changed: every cached roster page is
 * stale, and so are the per-role member counts of the Roles page (a removal
 * drops the member's role links). */
export const invalidateTenantMembers = async (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) => {
	await Promise.all([
		queryClient.invalidateQueries({
			queryKey: tenantMembersApi.members.getKey(),
		}),
		queryClient.invalidateQueries({ queryKey: tenantRolesApi.roles.getKey() }),
	]);
};

/** A role was changed meanwhile and can no longer be given: its list flags are stale. */
const refreshRolesAfterUngrantable = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
	error: unknown,
) => {
	const failure = toApiFailure(error);
	if (
		failure.kind === 'problem' &&
		failure.translationKey === 'cannot-give-role-with-unheld-permissions'
	) {
		return queryClient.invalidateQueries({
			queryKey: tenantRolesApi.roles.getKey(),
		});
	}
};

/** One member's roles changed: the roster and role counts are stale, and so are
 * the actor's permissions when the saved member is the actor. */
export const useTenantChangeRolesMutation = (actorUserId: string | null) => {
	const queryClient = useQueryClient();

	return tenantMembersApi.changeRoles.useMutation({
		onSettled: (_data, _error, { userId }) =>
			Promise.all([
				invalidateTenantMembers(queryClient),
				userId === actorUserId
					? queryClient.invalidateQueries({
							queryKey: tenantPermissionsApi.effective.getKey(),
						})
					: undefined,
			]),
	});
};

/** A refused invitation shows a stale list: the role is gone, the person is
 * already a member, or the invitation already exists. */
export const refreshAfterInviteRefusal = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
	error: unknown,
) => {
	const failure = toApiFailure(error);
	if (failure.kind !== 'problem' && failure.kind !== 'validation') {
		return undefined;
	}
	switch (failure.translationKey) {
		case 'not-found':
			return queryClient.invalidateQueries({
				queryKey: tenantRolesApi.roles.getKey(),
			});
		case 'user-already-member-of-tenant':
			return invalidateTenantMembers(queryClient);
		case 'pending-invitation-exists':
			return queryClient.invalidateQueries({
				queryKey: tenantMembersApi.invitations.getKey(),
			});
		default:
			return undefined;
	}
};

export const useTenantInviteMutation = () => {
	const queryClient = useQueryClient();

	return tenantMembersApi.invite.useMutation({
		onError: (error) =>
			Promise.all([
				refreshRolesAfterUngrantable(queryClient, error),
				refreshAfterInviteRefusal(queryClient, error),
			]),
		// A sent invitation is pending: the invitations list is stale.
		onSuccess: () =>
			queryClient.invalidateQueries({
				queryKey: tenantMembersApi.invitations.getKey(),
			}),
	});
};

const invalidateTenantPendingInvitations = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) =>
	queryClient.invalidateQueries({
		queryKey: tenantMembersApi.invitations.getKey(),
	});

const isAcceptedMeanwhile = (error: unknown) => {
	const failure = toApiFailure(error);

	return (
		failure.kind === 'problem' &&
		failure.translationKey === 'invitation-token-already-accepted'
	);
};

/** The two invitation row actions; each refreshes the list once settled (the real
 * state after a refusal), and the roster too when it was accepted meanwhile. */
export const useTenantInvitationActionMutations = () => {
	const queryClient = useQueryClient();
	const onSettled = (_data: unknown, error: unknown) =>
		Promise.all([
			invalidateTenantPendingInvitations(queryClient),
			isAcceptedMeanwhile(error)
				? invalidateTenantMembers(queryClient)
				: undefined,
		]);

	return {
		revoke: tenantMembersApi.revokeInvitation.useMutation({ onSettled }),
		resend: tenantMembersApi.resendInvitation.useMutation({ onSettled }),
	};
};

/** The three row actions; each refreshes the roster once settled, so a refusal
 * (already suspended, already removed) also shows the row as it really is. */
export const useTenantMemberActionMutations = () => {
	const queryClient = useQueryClient();
	const onSettled = () => invalidateTenantMembers(queryClient);

	return {
		suspend: tenantMembersApi.suspend.useMutation({ onSettled }),
		reactivate: tenantMembersApi.reactivate.useMutation({ onSettled }),
		remove: tenantMembersApi.remove.useMutation({ onSettled }),
	};
};

/** What a page passes while the workspace tenant may still be unresolved. */
type TenantMembersQueryInput = Omit<TenantMembersQueryVariables, 'tenantId'> & {
	tenantId: string | null;
};

/** `skipToken` until the tenant is resolved (no request without one). */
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
