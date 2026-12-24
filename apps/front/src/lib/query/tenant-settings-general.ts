import { createUntypedString } from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { skipToken, useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import {
	normalizeNullableFileUrl,
	toRootRelativeApiFileUrl,
} from '~/lib/api-client/resolve-api-file-url';

import type {
	TenantSettingsGeneralResult,
	UpdateTenantSettingsGeneralBody,
} from '@org/client-ts/models/index';

import { required, tenant } from './kit';

export type TenantSettingsGeneral = {
	id: string;
	code: string | null;
	name: string;
	logoUrl: string | null;
	legalName: string | null;
	description: string | null;
	websiteUrl: string | null;
	billingEmail: string | null;
	supportEmail: string | null;
	defaultLocale: string | null;
	timezone: string | null;
};

export type TenantSettingsGeneralUpdateInput = {
	tenantId: string;
	name?: string;
	logoUrl?: string | null;
	legalName?: string | null;
	description?: string | null;
	websiteUrl?: string | null;
	billingEmail?: string | null;
	supportEmail?: string | null;
	defaultLocale?: string | null;
	timezone?: string | null;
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

export const toTenantSettingsGeneral = (
	result: TenantSettingsGeneralResult | null | undefined,
): TenantSettingsGeneral | null => {
	const id = normalizeString(result?.id?.toString() ?? undefined);
	if (!id) {
		return null;
	}

	return {
		id,
		code: normalizeString(result?.code),
		name: normalizeString(result?.name) ?? '',
		logoUrl: normalizeNullableFileUrl(result?.logoUrl),
		legalName: normalizeString(result?.legalName),
		description: normalizeString(result?.description),
		websiteUrl: normalizeString(result?.websiteUrl),
		billingEmail: normalizeString(result?.billingEmail),
		supportEmail: normalizeString(result?.supportEmail),
		defaultLocale: normalizeString(result?.defaultLocale),
		timezone: normalizeString(result?.timezone),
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

const CLEARABLE_BODY_FIELDS = [
	'logoUrl',
	'legalName',
	'description',
	'websiteUrl',
	'billingEmail',
	'supportEmail',
	'defaultLocale',
	'timezone',
] as const;

export const buildUpdateTenantSettingsGeneralBody = (
	input: TenantSettingsGeneralUpdateInput,
): UpdateTenantSettingsGeneralBody => {
	const body: UpdateTenantSettingsGeneralBody = {};

	if (input.name !== undefined) {
		const name = input.name.trim();
		if (name.length > 0) {
			body.name = createUntypedString(name);
		}
	}

	for (const key of CLEARABLE_BODY_FIELDS) {
		const value = input[key];
		if (value === undefined) {
			continue;
		}

		const normalized = normalizeUpdateStringField(value);
		body[key] =
			normalized == null
				? null
				: createUntypedString(
						key === 'logoUrl'
							? toRootRelativeApiFileUrl(normalized)
							: normalized,
					);
	}

	return body;
};

/** The `tenant-settings-general` family (#2766): the tenant's general
 * settings and their update, through the named tenant's client. */
export const tenantSettingsGeneralApi = router(
	['tenant', 'tenant-settings-general'],
	{
		settings: tenant.query<TenantSettingsGeneralResult, { tenantId: string }>({
			resource: 'tenant settings general',
			fetch: (client) => client.settings.general.get(),
		}),
		update: tenant.mutation<
			TenantSettingsGeneralResult,
			TenantSettingsGeneralUpdateInput
		>({
			run: async (client, input) =>
				required(
					await client.settings.general.patch(
						buildUpdateTenantSettingsGeneralBody(input),
					),
					'updated tenant settings general',
				),
			meta: { silentSuccess: true },
		}),
	},
);

/**
 * The tenant's general settings. `tenantId` comes from the resolved
 * workspace tenant (see `useResolvedWorkspaceTenantId`); the hook waits
 * (`skipToken`) until a tenant is actually resolved.
 */
export const useTenantSettingsGeneralQuery = (tenantId: string | null) =>
	tenantSettingsGeneralApi.settings.useQuery({
		variables: tenantId === null ? skipToken : { tenantId },
	});

export const invalidateTenantSettingsGeneralQuery = async (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
	tenantId: string,
): Promise<void> => {
	await queryClient.invalidateQueries({
		queryKey: tenantSettingsGeneralApi.settings.getKey({ tenantId }),
	});
};

export const useUpdateTenantSettingsGeneralMutation = () => {
	const queryClient = useQueryClient();
	return tenantSettingsGeneralApi.update.useMutation({
		onSuccess: (_data, variables) => {
			void invalidateTenantSettingsGeneralQuery(
				queryClient,
				variables.tenantId,
			);
		},
	});
};
