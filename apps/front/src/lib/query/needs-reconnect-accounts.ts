import { skipToken } from '@tanstack/react-query';
import { router } from 'react-query-kit';

import type { FindNeedsReconnectAccountsForTenantResponse } from '@org/client-ts/models/index';

import { tenant } from './kit';

type NeedsReconnectAccount = {
	id: string;
	displayHandle: string;
	provider: string;
	lastError: string | null;
};

export type NeedsReconnectAccounts = NeedsReconnectAccount[];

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

/**
 * Maps the generated Kiota response onto the banner contract. `lastError` is
 * the server-sanitised human-readable cause and is shown verbatim (Epic C §4,
 * transparent-failure rule); a missing cause falls back to generic copy in the
 * banner rather than being invented here.
 */
export const toNeedsReconnectAccounts = (
	result: FindNeedsReconnectAccountsForTenantResponse | null | undefined,
): NeedsReconnectAccounts => {
	const accounts = result?.accounts ?? [];

	return accounts
		.map((account) => {
			const id = normalizeString(account.id?.toString());
			if (!id) {
				return null;
			}

			return {
				id,
				displayHandle: normalizeString(account.displayHandle) ?? '',
				provider: normalizeString(account.provider) ?? '',
				lastError: normalizeString(account.lastError),
			} satisfies NeedsReconnectAccount;
		})
		.filter((account) => account !== null);
};

/**
 * The `needs-reconnect-accounts` family (#2766): the calling tenant's social
 * accounts that need reconnection (C4 banner data), read through the client of
 * the tenant the variables name.
 *
 * Session-stable per tenant: the list changes only through connect/reconnect/
 * disconnect mutations, which invalidate this key explicitly. No refocus
 * refetch — the banner must not flicker while the user reads the cause.
 */
export const needsReconnectAccountsApi = router(
	['tenant', 'needs-reconnect-accounts'],
	{
		list: tenant.query<
			FindNeedsReconnectAccountsForTenantResponse,
			{ tenantId: string }
		>({
			resource: 'needs-reconnect accounts',
			fetch: (client) => client.socialAccounts.needsReconnectAccounts.get(),
			staleTime: Infinity,
			refetchOnWindowFocus: false,
		}),
	},
);

/**
 * The calling tenant's social accounts that need reconnection (C4 banner data).
 * Waits (`skipToken`) until a workspace tenant is resolved
 * (`useResolvedWorkspaceTenantId`).
 */
export const useNeedsReconnectAccountsQuery = (tenantId: string | null) =>
	needsReconnectAccountsApi.list.useQuery({
		variables: tenantId === null ? skipToken : { tenantId },
	});
