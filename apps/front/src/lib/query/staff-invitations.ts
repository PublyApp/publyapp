import {
	createUntypedArray,
	createUntypedObject,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import {
	trimStringOrUndefined,
	type SortOrder,
} from '~/lib/url-state/table-search-params';

import type {
	ApiResponse,
	BulkCreateStaffInvitationsBody,
	BulkRevokeStaffInvitationsBody,
	BulkStaffInvitationActionResult,
	BulkStaffInvitationsCreated,
	FindStaffInvitationsResult,
	GetStaffInvitationLinkResult,
	StaffInvitationDetails,
} from '@org/client-ts/models/index';

import { required, staff } from './kit';

export type StaffInvitationInput = {
	email: string;
	roleIds: string[];
};

export type BulkCreateStaffInvitationsInput = {
	invitations: StaffInvitationInput[];
};

export type StaffInvitationsQueryVariables = {
	q?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
	status?: string;
	/** CSV of role ids: invitations holding ANY of them. */
	roleId?: string;
};

export type StaffInvitationDetailsVariables = {
	invitationId: string;
};

export type StaffInvitationActionVariables = {
	invitationId: string;
};

export const buildFindStaffInvitationsQueryParameters = (
	variables: StaffInvitationsQueryVariables,
) => ({
	...toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	// Keep the legacy numeric limit (0 and NaN included).
	limit:
		typeof variables.size === 'number' ? String(variables.size) : undefined,
	status: trimStringOrUndefined(variables.status),
	roleId: trimStringOrUndefined(variables.roleId),
});

const buildBulkCreateStaffInvitationsBody = (
	input: BulkCreateStaffInvitationsInput,
): BulkCreateStaffInvitationsBody => ({
	invitations: createUntypedArray(
		input.invitations.map((invitation) =>
			createUntypedObject({
				email: createUntypedString(invitation.email),
				roleIds: createUntypedArray(
					invitation.roleIds.map((roleId) => createUntypedString(roleId)),
				),
			}),
		),
	),
});

export type BulkRevokeStaffInvitationsInput = {
	invitationIds: string[];
};

// The kiota body model is untyped-node based; this builder is the one place
// that owns the `{ invitationIds: [...] }` wire shape for
// POST /staff/invitations/bulk-revoke.
export const buildBulkRevokeStaffInvitationsBody = (
	input: BulkRevokeStaffInvitationsInput,
): BulkRevokeStaffInvitationsBody => ({
	invitationIds: createUntypedArray(
		input.invitationIds.map((invitationId) =>
			createUntypedString(invitationId),
		),
	),
});

export const staffInvitationsApi = router(['staff', 'staff-invitations'], {
	list: staff.query<FindStaffInvitationsResult, StaffInvitationsQueryVariables>(
		{
			resource: 'staff invitations',
			fetch: (client, variables) =>
				client.staff.invitations.get({
					queryParameters: buildFindStaffInvitationsQueryParameters(variables),
				}),
		},
	),
	details: staff.query<StaffInvitationDetails, StaffInvitationDetailsVariables>(
		{
			resource: 'staff invitation details',
			fetch: (client, variables) =>
				client.staff.invitations.byInvitationId(variables.invitationId).get(),
		},
	),
	link: staff.mutation<
		GetStaffInvitationLinkResult,
		StaffInvitationActionVariables
	>({
		run: async (client, variables) =>
			required(
				await client.staff.invitations
					.byInvitationId(variables.invitationId)
					.link.get(),
				'staff invitation link',
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	resend: staff.mutation<
		ApiResponse | undefined,
		StaffInvitationActionVariables
	>({
		run: (client, variables) =>
			client.staff.invitations
				.byInvitationId(variables.invitationId)
				.resend.post(),
		meta: { successMessage: 'resend-invitation-success' },
	}),
	revoke: staff.mutation<
		ApiResponse | undefined,
		StaffInvitationActionVariables
	>({
		run: (client, variables) =>
			client.staff.invitations.byInvitationId(variables.invitationId).delete(),
		meta: { successMessage: 'revoke-invitation-success' },
	}),
	bulkCreate: staff.mutation<
		BulkStaffInvitationsCreated | undefined,
		BulkCreateStaffInvitationsInput
	>({
		run: (client, variables) =>
			client.staff.invitations.bulk.post(
				buildBulkCreateStaffInvitationsBody(variables),
			),
		meta: {
			successMessage: 'invitations-sent-successfully',
			validationHandledByForm: true,
		},
	}),
	bulkRevoke: staff.mutation<
		BulkStaffInvitationActionResult | undefined,
		BulkRevokeStaffInvitationsInput
	>({
		run: (client, variables) =>
			client.staff.invitations.bulkRevoke.post(
				buildBulkRevokeStaffInvitationsBody(variables),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
});

/** Invalidates the staff-invitations list and every invitation's details
 * entry — both nest under `staffInvitationsApi.getKey()`. */
export const invalidateStaffInvitations = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) => queryClient.invalidateQueries({ queryKey: staffInvitationsApi.getKey() });

export const useBulkCreateStaffInvitationsMutation = () =>
	staffInvitationsApi.bulkCreate.useMutation();

export const useBulkRevokeStaffInvitationsMutation = () =>
	staffInvitationsApi.bulkRevoke.useMutation();

export const useStaffInvitationsQuery = (
	variables: StaffInvitationsQueryVariables,
	options?: { enabled?: boolean },
) =>
	staffInvitationsApi.list.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useStaffInvitationDetailsQuery = (
	variables: StaffInvitationDetailsVariables,
) => staffInvitationsApi.details.useQuery({ variables });

/**
 * A breadcrumb `entity` crumb's `query`/`select` pair for the invitation
 * detail route — same query key as `useStaffInvitationDetailsQuery`, so
 * TanStack Query dedupes and a cached name paints the crumb instantly. An
 * invitation has no display name of its own, so the invitee's email is the
 * human identifier (matches the detail page's own heading).
 */
export const staffInvitationCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffInvitationsApi.details.getKey({
		invitationId: params.invitationId,
	}),
	// `fetcher`'s exposed type is `T | Promise<T>`; the async wrapper keeps
	// the crumb contract (`() => Promise<payload>`) while reading the same
	// declaration the page's detail query uses.
	queryFn: async () =>
		staffInvitationsApi.details.fetcher({
			invitationId: params.invitationId,
		}),
});

export const selectStaffInvitationCrumbName = (
	data: unknown,
): string | undefined => {
	const email = (data as StaffInvitationDetails | null | undefined)?.email;
	const trimmed = email?.trim();
	if (trimmed) {
		return trimmed;
	}
	return undefined;
};

export const useStaffInvitationLinkMutation = () =>
	staffInvitationsApi.link.useMutation();

export const useResendStaffInvitationMutation = () =>
	staffInvitationsApi.resend.useMutation();

export const useRevokeStaffInvitationMutation = () =>
	staffInvitationsApi.revoke.useMutation();
