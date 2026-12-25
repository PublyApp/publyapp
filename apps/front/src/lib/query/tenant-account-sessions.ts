import {
	type QueryClient,
	skipToken,
	useQueryClient,
} from '@tanstack/react-query';
import { router } from 'react-query-kit';

import type {
	ApiResponse,
	CloseOtherSessionsResult,
	OwnSessionResult,
} from '@org/client-ts/models/index';

import { required, tenant } from './kit';

export type OwnSession = {
	id: string;
	isCurrent: boolean;
	/** The last time the session was used (its opening, until it is used again). */
	lastActivityAt: Date | null;
	userAgent: string | null;
};

/**
 * A row without an id cannot be closed or keyed: it is not a session to show.
 * The current session comes first (the mock-up's order); the API's order
 * (most recently active first) is kept for the others.
 */
export const toOwnSessions = (
	results: readonly OwnSessionResult[] | null | undefined,
): OwnSession[] =>
	(results ?? [])
		.flatMap((result) =>
			result.id
				? [
						{
							id: result.id.toString(),
							isCurrent: result.isCurrent === true,
							lastActivityAt: result.lastSeenAt ?? result.createdAt ?? null,
							userAgent: result.userAgent ?? null,
						},
					]
				: [],
		)
		.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));

/** The `tenant-account-sessions` family: the signed-in user's own sessions, listed and closed. */
export const tenantAccountSessionsApi = router(
	['tenant', 'tenant-account-sessions'],
	{
		sessions: tenant.query<OwnSessionResult[], { tenantId: string }>({
			resource: 'own sessions',
			fetch: (client) => client.account.sessions.get(),
		}),
		// The page owns every message (a closed-elsewhere row, the real cause of a 409/403).
		close: tenant.mutation<
			ApiResponse,
			{ tenantId: string; sessionId: string }
		>({
			meta: { silentSuccess: true, skipGlobalErrorHandler: true },
			run: async (client, { sessionId }) =>
				required(
					await client.account.sessions.bySessionId(sessionId).delete(),
					'session close',
				),
		}),
		closeOthers: tenant.mutation<
			CloseOtherSessionsResult,
			{ tenantId: string }
		>({
			meta: { silentSuccess: true, skipGlobalErrorHandler: true },
			run: async (client) =>
				required(
					await client.account.sessions.revokeOthers.post(),
					'other sessions close',
				),
		}),
	},
);

/** `skipToken` until the workspace tenant is resolved (no cache entry without one). */
export const useOwnSessionsQuery = (tenantId: string | null) =>
	tenantAccountSessionsApi.sessions.useQuery({
		variables: tenantId === null ? skipToken : { tenantId },
	});

/** Marks the own-sessions list of this tenant stale. */
export const invalidateOwnSessions = (
	queryClient: QueryClient,
	tenantId: string,
) =>
	queryClient.invalidateQueries({
		queryKey: tenantAccountSessionsApi.sessions.getKey({ tenantId }),
	});

/** Re-reads the list: after any outcome, so a row closed elsewhere disappears too. */
export const useRefreshOwnSessions = (tenantId: string | null) => {
	const queryClient = useQueryClient();
	return () =>
		tenantId === null
			? Promise.resolve()
			: invalidateOwnSessions(queryClient, tenantId);
};
