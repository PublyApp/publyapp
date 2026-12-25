/** @vitest-environment jsdom */
/**
 * Pins the staff team overview's counter cache contract (CI #2315 rounds 3/3b):
 *
 * - every section's counter is ONE filter-independent query entry
 *   (`{ size: 1 }` / `{ limit: 100 }`), so the side panel never refetches on a
 *   page/filter change and always reads the whole collection;
 * - a page rendering a list publishes its response under that entry ONLY when
 *   its variables carry no filter/search — the API facets the FILTERED
 *   collection, so a filtered response is a slice, not a counter;
 * - `staleTime: Infinity` belongs to the canonical counter entry alone; the
 *   page's own list keeps the app's normal freshness.
 */
import {
	QueryClient,
	QueryClientProvider,
	type QueryClientConfig,
} from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { staffInvitationsApi } from '~/lib/query/staff-invitations';
import {
	STAFF_TEAM_COUNT_VARIABLES,
	staffTeamCountQueryKey,
} from '~/lib/query/staff-team-counters';
import type { staffUsersApi } from '~/lib/query/staff-users';
import { getBrowserTimeZone } from '~/utils/format-time';

import type { QueryArgumentRecord } from '@org/shared-ts/lib/query/keys';

import { useStaffTeamOverview } from './_staff-list-team';

type StaffCounterListResult = {
	data: never[];
	totalCount: number;
};

const mocks = vi.hoisted(() => {
	// The real declarations are exercised by their own modules; here we only
	// need the key/fetcher pair the team overview calls.
	const listFetcher = () =>
		vi.fn<
			(variables: QueryArgumentRecord) => Promise<StaffCounterListResult>
		>();

	return {
		staffUsersApi: {
			getKey: vi.fn<typeof staffUsersApi.getKey>(() => [
				'staff',
				'staff-users',
			]),
			list: {
				getKey: vi.fn<(variables: QueryArgumentRecord) => unknown[]>(
					(variables) => ['staff', 'staff-users', 'list', variables],
				),
				fetcher: listFetcher(),
			},
		},
		staffInvitationsApi: {
			getKey: vi.fn<typeof staffInvitationsApi.getKey>(() => [
				'staff',
				'staff-invitations',
			]),
			list: {
				getKey: vi.fn<(variables: QueryArgumentRecord) => unknown[]>(
					(variables) => ['staff', 'staff-invitations', 'list', variables],
				),
				fetcher: listFetcher(),
			},
		},
		staffRolesList: {
			getKey: vi.fn<(variables: QueryArgumentRecord) => unknown[]>(
				(variables) => ['staff', 'staff-roles', 'list', variables],
			),
			fetcher: vi.fn<
				(variables: QueryArgumentRecord) => Promise<{
					data: [];
					totalCount: number;
				}>
			>((_variables) => Promise.resolve({ data: [], totalCount: 0 })),
		},
	};
});

vi.mock('~/lib/query/staff-users', () => ({
	staffUsersApi: mocks.staffUsersApi,
}));
vi.mock('~/lib/query/staff-invitations', () => ({
	staffInvitationsApi: mocks.staffInvitationsApi,
}));
vi.mock('~/lib/query/staff-roles', () => ({
	staffRolesApi: {
		getKey: () => ['staff', 'staff-roles'],
		list: mocks.staffRolesList,
	},
}));

const OPTIONS = {
	defaultOptions: { queries: { retry: false } },
} satisfies QueryClientConfig;

const UNFILTERED_RESULT = {
	data: [],
	totalCount: 12,
	counts: { pending: 3, accepted: 4, expired: 2, revoked: 3 },
};

const FILTERED_RESULT = {
	data: [],
	totalCount: 2,
	counts: { pending: 0, accepted: 0, expired: 0, revoked: 2 },
};

const invitationsFetcher = () => mocks.staffInvitationsApi.list.fetcher;

// The family root plus the `list` leaf and its variables — the exact key the
// real list declaration builds.
const INVITATIONS_COUNT_KEY = [
	'staff',
	'staff-invitations',
	'list',
	{ size: 1 },
];
const invitationsPageKey = (variables: QueryArgumentRecord) => [
	'staff',
	'staff-invitations',
	'list',
	variables,
];

let queryClient: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
	queryClient = new QueryClient(OPTIONS);
	mocks.staffUsersApi.list.fetcher
		.mockReset()
		.mockResolvedValue({ data: [], totalCount: 0 });
	mocks.staffInvitationsApi.list.fetcher
		.mockReset()
		.mockResolvedValue(UNFILTERED_RESULT);
	mocks.staffRolesList.fetcher
		.mockReset()
		.mockResolvedValue({ data: [], totalCount: 0 });
});

afterEach(cleanup);

describe('useStaffTeamOverview counter cache', () => {
	test('falls back to filter-independent one-row variables', async () => {
		renderHook(() => useStaffTeamOverview(), { wrapper });

		await waitFor(() => {
			expect(invitationsFetcher()).toHaveBeenCalledWith(
				STAFF_TEAM_COUNT_VARIABLES.invitations,
			);
			expect(mocks.staffUsersApi.list.fetcher).toHaveBeenCalledWith(
				STAFF_TEAM_COUNT_VARIABLES.staff,
			);
			expect(mocks.staffRolesList.fetcher).toHaveBeenCalledWith(
				STAFF_TEAM_COUNT_VARIABLES.roles,
			);
		});
		expect(STAFF_TEAM_COUNT_VARIABLES.invitations).toEqual({ size: 1 });
	});

	test('the canonical key is the scoped list key plus the count variables', () => {
		expect(staffTeamCountQueryKey('invitations')).toEqual(
			INVITATIONS_COUNT_KEY,
		);
		expect(staffTeamCountQueryKey('staff')).toEqual([
			'staff',
			'staff-users',
			'list',
			{ size: 1, timeZone: getBrowserTimeZone() },
		]);
		expect(staffTeamCountQueryKey('roles')).toEqual([
			'staff',
			'staff-roles',
			'list',
			{ limit: 100 },
		]);
	});

	test('publishes an unfiltered page response under the canonical counter key', async () => {
		// Paging/sort never move `counts`/`totalCount` (the API facets before
		// cursor/order/limit), so this page IS the whole collection.
		const pageVariables = {
			size: 100,
			sortId: 'created_at',
			sortOrder: 'desc' as const,
		};
		renderHook(() => useStaffTeamOverview({ invitations: pageVariables }), {
			wrapper,
		});

		await waitFor(() => {
			expect(queryClient.getQueryData(INVITATIONS_COUNT_KEY)).toEqual(
				UNFILTERED_RESULT,
			);
		});
		// The page's own entry was reused: no second `{ size: 1 }` GET.
		expect(invitationsFetcher()).toHaveBeenCalledTimes(1);
		expect(invitationsFetcher()).toHaveBeenCalledWith(pageVariables);
	});

	test('keeps the last known counts while another page of the list loads', async () => {
		const { result, rerender } = renderHook(
			(pageVariables: QueryArgumentRecord) =>
				useStaffTeamOverview({ invitations: pageVariables }),
			{ wrapper, initialProps: { size: 100 } as QueryArgumentRecord },
		);
		await waitFor(() => {
			expect(queryClient.getQueryData(INVITATIONS_COUNT_KEY)).toEqual(
				UNFILTERED_RESULT,
			);
		});
		invitationsFetcher().mockReturnValue(new Promise(() => {}));

		rerender({ size: 100, cursor: 'next' });

		expect(result.current.counts.invitations).toBe(
			UNFILTERED_RESULT.totalCount,
		);
	});

	test('does not publish a status-filtered page response', async () => {
		const pageVariables = { size: 100, status: 'revoked' };
		const pageKey = invitationsPageKey(pageVariables);
		// The page's own hook already loaded the filtered slice.
		queryClient.setQueryData(pageKey, FILTERED_RESULT);

		const { result } = renderHook(
			() => useStaffTeamOverview({ invitations: pageVariables }),
			{ wrapper },
		);

		await waitFor(() => {
			expect(result.current.counts.invitations).toBe(
				UNFILTERED_RESULT.totalCount,
			);
		});
		expect(queryClient.getQueryData(INVITATIONS_COUNT_KEY)).toEqual(
			UNFILTERED_RESULT,
		);
		expect(queryClient.getQueryData(INVITATIONS_COUNT_KEY)).not.toEqual(
			FILTERED_RESULT,
		);
		// The filtered page response is never fetched *or* published by the
		// counter: the counter reads its own unfiltered entry.
		expect(invitationsFetcher()).not.toHaveBeenCalledWith(pageVariables);
		expect(invitationsFetcher()).toHaveBeenCalledWith(
			STAFF_TEAM_COUNT_VARIABLES.invitations,
		);
	});

	test('does not publish a searched page response', async () => {
		const pageVariables = { size: 100, q: 'ada' };
		queryClient.setQueryData(
			invitationsPageKey(pageVariables),
			FILTERED_RESULT,
		);

		const { result } = renderHook(
			() => useStaffTeamOverview({ invitations: pageVariables }),
			{ wrapper },
		);

		await waitFor(() => {
			expect(result.current.counts.invitations).toBe(
				UNFILTERED_RESULT.totalCount,
			);
		});
		expect(queryClient.getQueryData(INVITATIONS_COUNT_KEY)).toEqual(
			UNFILTERED_RESULT,
		);
		expect(invitationsFetcher()).not.toHaveBeenCalledWith(pageVariables);
	});

	test('the canonical counter entry is never stale', async () => {
		const { unmount } = renderHook(() => useStaffTeamOverview(), { wrapper });
		await waitFor(() => {
			expect(invitationsFetcher()).toHaveBeenCalledTimes(1);
		});
		unmount();

		// Age the counter past every plausible default `staleTime`.
		queryClient.setQueryData(INVITATIONS_COUNT_KEY, UNFILTERED_RESULT, {
			updatedAt: Date.now() - 60_000,
		});
		const counterObserverResult = () =>
			queryClient
				.getQueryCache()
				.find({ queryKey: INVITATIONS_COUNT_KEY })
				?.observers[0]?.getCurrentResult();

		// An aged-but-fresh counter is reused in place, never re-fetched, and
		// its observer still reports the minute-old data as fresh — the only
		// way that happens is `staleTime: Infinity`.
		renderHook(() => useStaffTeamOverview(), { wrapper });
		await waitFor(() => {
			expect(counterObserverResult()?.data).toEqual(UNFILTERED_RESULT);
		});
		expect(counterObserverResult()?.isStale).toBe(false);
		expect(invitationsFetcher()).toHaveBeenCalledTimes(1);
	});

	test("the page list keeps the app's normal freshness", async () => {
		const pageVariables = { size: 100 };
		const first = renderHook(
			() => useStaffTeamOverview({ invitations: pageVariables }),
			{ wrapper },
		);
		await waitFor(() => {
			expect(invitationsFetcher()).toHaveBeenCalledTimes(1);
		});
		first.unmount();

		// Age the page entry only: a normal list re-fetches when stale, unlike
		// the counter entry above.
		queryClient.setQueryData(
			invitationsPageKey(pageVariables),
			UNFILTERED_RESULT,
			{ updatedAt: Date.now() - 60_000 },
		);
		renderHook(() => useStaffTeamOverview({ invitations: pageVariables }), {
			wrapper,
		});
		await waitFor(() => {
			expect(invitationsFetcher()).toHaveBeenCalledTimes(2);
		});
	});
});
