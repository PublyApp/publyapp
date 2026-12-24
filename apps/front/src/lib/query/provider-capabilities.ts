import { skipToken } from '@tanstack/react-query';
import { useMemo } from 'react';
import { router } from 'react-query-kit';

import type { GetProviderCapabilitiesForTenantResponse } from '@org/client-ts/models/index';

import { tenant } from './kit';

/**
 * The `provider-capabilities` family (#2766): `GET /publishing/capabilities`,
 * what each provider accepts and whether the operator lets tenants connect it
 * (#2184), through the client of the tenant the variables name.
 */
export const providerCapabilitiesApi = router(
	['tenant', 'provider-capabilities'],
	{
		get: tenant.query<
			GetProviderCapabilitiesForTenantResponse,
			{ tenantId: string }
		>({
			resource: 'provider capabilities',
			fetch: (client) => client.publishing.capabilities.get(),
		}),
	},
);

/** The providers the operator switched off, for the current workspace tenant;
 * empty until the answer is known (see `toDisabledProviders`). */
export const useDisabledProviders = (
	tenantId: string | null,
): ReadonlySet<string> => {
	const query = providerCapabilitiesApi.get.useQuery({
		// `skipToken` until a tenant resolves: no cache entry uses a placeholder id.
		variables: tenantId === null ? skipToken : { tenantId },
	});

	// Stable while the answer is unchanged: callers use it as a memo dependency.
	return useMemo(() => toDisabledProviders(query.data), [query.data]);
};

/** Wire names of the providers the operator switched off. Fail-open: with no
 * answer yet nothing is hidden, the connect endpoints still refuse a disabled
 * provider, so a late answer only removes a button that would have failed. */
export const toDisabledProviders = (
	data: GetProviderCapabilitiesForTenantResponse | null | undefined,
): ReadonlySet<string> => {
	const disabled = new Set<string>();

	for (const item of data?.items ?? []) {
		if (item?.enabled === false && typeof item.provider === 'string') {
			disabled.add(item.provider);
		}
	}

	return disabled;
};
