import { skipToken } from '@tanstack/react-query';
import { useMemo } from 'react';
import { router } from 'react-query-kit';

import type { GetProviderCapabilitiesForTenantResponse } from '@org/client-ts/models/index';

import { tenant } from './kit';

/** `GET /publishing/capabilities`: what each provider accepts and whether the
 * operator lets tenants connect it (#2184). One leaf per workspace tenant; the
 * fetcher reads through that tenant's client. */
export const providerCapabilitiesApi = router(
	['tenant', 'provider-capabilities'],
	{
		capabilities: tenant.query<
			GetProviderCapabilitiesForTenantResponse,
			{ tenantId: string }
		>({
			resource: 'provider capabilities',
			fetch: (client) => client.publishing.capabilities.get(),
		}),
	},
);

/** The providers the operator switched off, for the current workspace tenant;
 * empty until the answer is known (see `toDisabledProviders`). A tenant that is
 * not resolved yet is `skipToken`: no cache entry without an id, never a
 * placeholder tenant. */
export const useDisabledProviders = (
	tenantId: string | null,
): ReadonlySet<string> => {
	const query = providerCapabilitiesApi.capabilities.useQuery({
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
