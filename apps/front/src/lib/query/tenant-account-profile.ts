import { createUntypedString } from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { skipToken, useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import {
	normalizeNullableFileUrl,
	toRootRelativeApiFileUrl,
} from '~/lib/api-client/resolve-api-file-url';

import type {
	AccountProfileResult,
	UpdateAccountProfileBody,
} from '@org/client-ts/models/index';
import { getUserFullName } from '@org/shared-ts/utils/user.utils';

import { required, tenant } from './kit';

export type TenantAccountProfile = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	avatarUrl: string | null;
	displayName: string | null;
};

export type AccountProfileUpdateInput = {
	tenantId: string;
	firstName?: string | null;
	lastName?: string | null;
	avatarUrl?: string | null;
};

const normalizeString = (value: string | null | undefined): string | null => {
	if (typeof value !== 'string') {
		return null;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return null;
};

export const toAccountProfile = (
	result: AccountProfileResult | null | undefined,
): TenantAccountProfile | null => {
	const id = normalizeString(result?.id?.toString() ?? undefined);
	if (!id) {
		return null;
	}

	const firstName = normalizeString(result?.firstName);
	const lastName = normalizeString(result?.lastName);

	return {
		id,
		email: normalizeString(result?.email) ?? '',
		firstName,
		lastName,
		avatarUrl: normalizeNullableFileUrl(result?.avatarUrl),
		displayName: getUserFullName({ firstName, lastName }) || null,
	};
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

export const buildUpdateAccountProfileBody = (
	input: AccountProfileUpdateInput,
): UpdateAccountProfileBody => {
	const body: UpdateAccountProfileBody = {};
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

/** The `tenant-account-profile` family (#2766): the signed-in user's
 * tenant-scoped profile and its update, through the named tenant's client. */
export const tenantAccountProfileApi = router(
	['tenant', 'tenant-account-profile'],
	{
		profile: tenant.query<AccountProfileResult, { tenantId: string }>({
			resource: 'tenant account role',
			fetch: (client) => client.account.profile.get(),
		}),
		update: tenant.mutation<AccountProfileResult, AccountProfileUpdateInput>({
			run: async (client, input) =>
				required(
					await client.account.profile.patch(
						buildUpdateAccountProfileBody(input),
					),
					'updated tenant account role',
				),
			meta: { silentSuccess: true },
		}),
	},
);

/**
 * The signed-in user's tenant-scoped profile. `tenantId` comes from the
 * resolved workspace tenant (see `useResolvedWorkspaceTenantId`); the hook
 * waits (`skipToken`) until a tenant is actually resolved.
 */
export const useAccountProfileQuery = (tenantId: string | null) =>
	tenantAccountProfileApi.profile.useQuery({
		variables: tenantId === null ? skipToken : { tenantId },
	});

export const invalidateAccountProfileQuery = async (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
	tenantId: string,
): Promise<void> => {
	await queryClient.invalidateQueries({
		queryKey: tenantAccountProfileApi.profile.getKey({ tenantId }),
	});
};

export const useUpdateAccountProfileMutation = () => {
	const queryClient = useQueryClient();
	return tenantAccountProfileApi.update.useMutation({
		onSuccess: (_data, variables) => {
			void invalidateAccountProfileQuery(queryClient, variables.tenantId);
		},
	});
};
