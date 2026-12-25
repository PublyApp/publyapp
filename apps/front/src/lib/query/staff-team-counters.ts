import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect } from 'react';
import { router } from 'react-query-kit';
import {
	staffInvitationsApi,
	type StaffInvitationsQueryVariables,
} from '~/lib/query/staff-invitations';
import {
	staffRolesApi,
	type StaffRolesQueryVariables,
} from '~/lib/query/staff-roles';
import {
	staffUsersApi,
	type StaffUsersQueryVariables,
} from '~/lib/query/staff-users';
import { getBrowserTimeZone } from '~/utils/format-time';

import type {
	FindStaffInvitationsResult,
	FindStaffRolesResult,
	FindStaffUsersResponse,
} from '@org/client-ts/models/index';
import type { QueryArgumentRecord } from '@org/shared-ts/lib/query/keys';

/**
 * The side panel's « Équipe » counters, from the lists' own `totalCount`
 * (issue #2301) — one row per list instead of a 100-row page whose length was
 * only a total when the page happened to be the whole collection.
 *
 * A page already rendering one of these lists passes the exact variables of
 * its own query: the shared query key lets TanStack dedupe them into a single
 * request (the KPI counters used to fire a second, distinct `size=1` GET on
 * every staff page). Those variables are published as the counter ONLY when
 * they carry no filter and no search — the API facets the filtered collection,
 * so a filtered response is a slice and would show its numbers on every staff
 * page. Filtered/searched calls fall back to the canonical unfiltered entry.
 */
export type StaffTeamOverviewQueries = {
	staff?: StaffUsersQueryVariables;
	invitations?: StaffInvitationsQueryVariables;
	roles?: StaffRolesQueryVariables;
};

/**
 * The counter queries' own variables — deliberately filter- and page-independent
 * so every staff section reads the SAME cache entry. A page rendering a list
 * seeds that entry from its response (below) instead of firing a second GET;
 * a filter change therefore adds only the filtered list request, and navigating
 * away and back reuses the list query.
 */
export const STAFF_TEAM_COUNT_VARIABLES = {
	// Read on each access: the zone can change while the tab stays open.
	get staff(): StaffUsersQueryVariables {
		return { size: 1, timeZone: getBrowserTimeZone() };
	},
	invitations: { size: 1 },
	roles: { limit: 100 },
} as const satisfies Required<StaffTeamOverviewQueries>;

/**
 * Counts are a snapshot kept fresh by invalidation, never by timer: a list
 * mutation invalidates the `staff/<list>` prefix, which re-fetches an active
 * counter. This is the ONLY place the team overview overrides freshness — a
 * page's own list keeps the app's normal `staleTime`.
 */
const STAFF_TEAM_COUNT_STALE_TIME = Infinity;

/**
 * The counter declarations (#2766): each one is a `list` leaf on the list
 * family's own root (`staffUsersApi.getKey()`, …), so its key
 * (`[...family, 'list', variables]`) IS the key the page's own list builds for
 * the same variables. That identity is the cache sharing, and a list
 * mutation's invalidation of the family reaches the counter. The fetcher is
 * the list declaration's own, so the counter and the page can never fetch
 * differently. `staleTime: Infinity` belongs to the counter entry alone.
 */
const staffUserCounts = router(staffUsersApi.getKey(), {
	list: router.query<FindStaffUsersResponse, StaffUsersQueryVariables>({
		fetcher: (variables) => staffUsersApi.list.fetcher(variables),
		staleTime: STAFF_TEAM_COUNT_STALE_TIME,
	}),
});

const staffInvitationCounts = router(staffInvitationsApi.getKey(), {
	list: router.query<
		FindStaffInvitationsResult,
		StaffInvitationsQueryVariables
	>({
		fetcher: (variables) => staffInvitationsApi.list.fetcher(variables),
		staleTime: STAFF_TEAM_COUNT_STALE_TIME,
	}),
});

const staffRoleCounts = router(staffRolesApi.getKey(), {
	list: router.query<FindStaffRolesResult, StaffRolesQueryVariables>({
		fetcher: (variables) => staffRolesApi.list.fetcher(variables),
		staleTime: STAFF_TEAM_COUNT_STALE_TIME,
	}),
});

const STAFF_TEAM_COUNT_LEAVES = {
	staff: staffUserCounts.list,
	invitations: staffInvitationCounts.list,
	roles: staffRoleCounts.list,
} as const;

/** The canonical counter entry, identical to the key the page list builds for
 * the same variables. */
export const staffTeamCountQueryKey = (
	section: keyof typeof STAFF_TEAM_COUNT_VARIABLES,
): QueryKey =>
	STAFF_TEAM_COUNT_LEAVES[section].getKey(STAFF_TEAM_COUNT_VARIABLES[section]);

/**
 * The API facets the FILTERED collection before cursor, ordering and page size
 * (`InvitationQueryService` « Facets over the whole filtered collection »,
 * `StaffUserQueryService`, `StaffRoleQueryAsStaffService`), so only these
 * variables leave `counts`/`totalCount` untouched. Anything else that carries
 * a value — `q`, `status`, `level`, … — is a filter or a search: that response
 * is a slice of the collection and must never be published as the counter.
 * Unknown keys default to « filter » on purpose, so a new filter can only
 * cause an extra counter GET, never a wrong count.
 */
const COUNT_NEUTRAL_QUERY_KEYS: ReadonlySet<string> = new Set([
	'size',
	'limit',
	'sortId',
	'sortOrder',
	'cursor',
	// Changes the day « connected today » is counted in, not the collection.
	'timeZone',
]);

/**
 * Never-fetched key for the page-list observer of a section the current page
 * does not render. It must not be the canonical counter key: two observers on
 * one query key overwrite each other's options (`Query.setOptions` takes the
 * last one), and the page observer deliberately carries no `staleTime` — it
 * would hand the counter the default freshness and lose `Infinity`.
 */
// A placeholder, not a declared query: a disabled observer never fetches nor
// holds data, but `useQuery` requires a key and it must not be the counter's.
const STAFF_TEAM_NO_PAGE_QUERY_KEY: QueryKey = ['staff-team', 'no-page'];

const carriesListFilter = (variables: QueryArgumentRecord): boolean =>
	Object.entries(variables).some(
		([key, value]) =>
			!COUNT_NEUTRAL_QUERY_KEYS.has(key) &&
			value !== undefined &&
			value !== null &&
			value !== '',
	);

type StaffListQueryOptions<TData, TVariables> = {
	getKey: (variables: TVariables) => QueryKey;
	fetcher: (variables: TVariables) => TData | Promise<TData>;
};

/** A page list is the whole collection only when it carries no filter/search. */
const isWholeCollection = (variables: QueryArgumentRecord | undefined) =>
	variables !== undefined && !carriesListFilter(variables);

/**
 * One section's numbers: read the page's OWN list entry while it is the whole
 * collection (same key and same normal freshness as the page's `use*Query`),
 * otherwise the canonical counter entry (`staleTime: Infinity` only there).
 * A whole-collection page response is copied to the canonical key so the next
 * staff section reads it instead of issuing a second GET.
 *
 * The counter's own observer is called by the three sections themselves
 * (a leaf's hook must be statically known): it arrives here as `counter`.
 */
const useStaffCounterSection = <TData, TVariables extends QueryArgumentRecord>(
	options: StaffListQueryOptions<TData, TVariables>,
	counter: { key: QueryKey; data: TData | undefined },
	pageVariables: TVariables | undefined,
	counterVariables: TVariables,
): TData | undefined => {
	const queryClient = useQueryClient();
	const pageIsWholeCollection = isWholeCollection(pageVariables);
	const pageQuery = useQuery({
		queryKey:
			pageVariables === undefined
				? STAFF_TEAM_NO_PAGE_QUERY_KEY
				: options.getKey(pageVariables),
		queryFn: () => options.fetcher(pageVariables ?? counterVariables),
		enabled: pageIsWholeCollection,
	});

	const pageData = pageQuery.data;
	const counterKey = counter.key;
	useEffect(() => {
		if (pageIsWholeCollection && pageData !== undefined) {
			queryClient.setQueryData(counterKey, pageData);
		}
	}, [queryClient, counterKey, pageIsWholeCollection, pageData]);

	// While another page of the list loads, the last known counts still hold.
	return pageIsWholeCollection ? (pageData ?? counter.data) : counter.data;
};

/** The three sections' counter data in one call: one hook for the page to
 * mark `// preload-exempt` (secondary side-panel data, never warmed).
 * A filtered page owns no whole-collection response: the counter is the only
 * correct source, and it stays in cache (fresh) across filter edits. */
export const useStaffTeamCounterData = ({
	staff,
	invitations,
	roles,
}: StaffTeamOverviewQueries = {}) => {
	const staffCounter = staffUserCounts.list.useQuery({
		variables: STAFF_TEAM_COUNT_VARIABLES.staff,
		enabled: !isWholeCollection(staff),
	});
	const invitationsCounter = staffInvitationCounts.list.useQuery({
		variables: STAFF_TEAM_COUNT_VARIABLES.invitations,
		enabled: !isWholeCollection(invitations),
	});
	const rolesCounter = staffRoleCounts.list.useQuery({
		variables: STAFF_TEAM_COUNT_VARIABLES.roles,
		enabled: !isWholeCollection(roles),
	});

	return {
		staffData: useStaffCounterSection(
			staffUsersApi.list,
			{ key: staffTeamCountQueryKey('staff'), data: staffCounter.data },
			staff,
			STAFF_TEAM_COUNT_VARIABLES.staff,
		),
		invitationsData: useStaffCounterSection(
			staffInvitationsApi.list,
			{
				key: staffTeamCountQueryKey('invitations'),
				data: invitationsCounter.data,
			},
			invitations,
			STAFF_TEAM_COUNT_VARIABLES.invitations,
		),
		rolesData: useStaffCounterSection(
			staffRolesApi.list,
			{ key: staffTeamCountQueryKey('roles'), data: rolesCounter.data },
			roles,
			STAFF_TEAM_COUNT_VARIABLES.roles,
		),
	};
};
