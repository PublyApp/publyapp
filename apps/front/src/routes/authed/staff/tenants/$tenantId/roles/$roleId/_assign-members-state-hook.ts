import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTableController } from '~/components/table/use-table-controller';
import {
	toStaffTenantRoleMemberAssignmentMap,
	useAssignStaffTenantRoleUserMutation,
	useStaffTenantRoleMemberAssignmentResolutionQuery,
	useUnassignStaffTenantRoleUserMutation,
} from '~/lib/query/staff-tenant-roles';
import {
	toStaffTenantUserRows,
	useStaffTenantUsersQuery,
	type StaffTenantUserRow,
} from '~/lib/query/staff-tenant-users';
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	ASSIGN_CANDIDATES_DEFAULT_SIZE,
	ASSIGN_CANDIDATES_DEFAULT_SORT,
	assignCandidatesQuery,
} from './_queries';

const EMPTY_SEARCH: TableSearchParams = {};

/** A copy of `ids` with `id` added or removed. */
const withMember = (
	ids: Set<string>,
	id: string,
	isMember: boolean,
): Set<string> => {
	const next = new Set(ids);
	if (isMember) {
		next.add(id);
	} else {
		next.delete(id);
	}
	return next;
};

const withMembers = (ids: Set<string>, added: string[]): Set<string> =>
	new Set([...ids, ...added]);

/** Folds a resolve response into the assigned set. A write in flight for an
 * id is never overridden by a read: the local truth being produced wins. */
const applyResolvedAssignments = (
	assigned: Set<string>,
	assignmentMap: Record<string, boolean>,
	pendingIds: Set<string>,
): Set<string> => {
	let next = assigned;
	for (const [userAccountId, isAssigned] of Object.entries(assignmentMap)) {
		if (!pendingIds.has(userAccountId)) {
			next = withMember(next, userAccountId, isAssigned);
		}
	}
	return next;
};

export type AssignMembersState = {
	controller: ReturnType<typeof useTableController>;
	usersQuery: ReturnType<typeof useStaffTenantUsersQuery>;
	rows: StaffTenantUserRow[];
	resolutionQuery: ReturnType<
		typeof useStaffTenantRoleMemberAssignmentResolutionQuery
	>;
	assignedIds: Set<string>;
	resolvedIds: Set<string>;
	pendingIds: Set<string>;
	handleToggle: (row: StaffTenantUserRow, checked: boolean) => Promise<void>;
};

/**
 * Owns the assign-members drawer's resolve/assign/unassign state machine:
 * the candidate tenant-users query, the batch resolve-assignment read with
 * its cache-key-busting generation, the optimistic assign/unassign toggles,
 * and the scope-pruning that keeps resolved truth bounded to the rows in view.
 *
 * The drawer-target reset (tenantId/roleId change) runs during render via
 * the "adjusting state on prop change" pattern rather than a prop-change
 * effect, so a new target never briefly flashes the previous role's
 * resolved/optimistic state (react-doctor no-adjust-state-on-prop-change).
 */
export const useAssignMembersState = ({
	tenantId,
	roleId,
	isOpen,
	onSessionExpired,
}: {
	tenantId: string;
	roleId: string;
	isOpen: boolean;
	onSessionExpired: () => void;
}): AssignMembersState => {
	const queryClient = useQueryClient();
	// Server-truth assignment state — seeded from the resolve endpoint below,
	// or promoted directly from a locally-committed write (never fabricated).
	const [assignedIds, setAssignedIds] = useState<Set<string>>(new Set());
	// Ids we have an AUTHORITATIVE answer for (a resolve response or a
	// completed local write). A row not yet in this set renders disabled
	// rather than unchecked-and-actionable (step4b-review MAJOR 3).
	const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set());
	const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
	const [search, setSearch] = useState<TableSearchParams>(EMPTY_SEARCH);
	const assignMember = useAssignStaffTenantRoleUserMutation();
	const unassignMember = useUnassignStaffTenantRoleUserMutation();

	// Cache-key-busting generation for the resolve query (step4b-rereview
	// MAJOR 2 — replaces the earlier `dataUpdatedAt`-vs-wall-clock approach,
	// which compared RECEIVE time against a commit timestamp; those aren't
	// causally ordered, so a slow pre-toggle fetch could still "look newer"
	// than a just-committed write. Bumping this after every commit forces a
	// BRAND NEW query key — a stale in-flight fetch from the previous
	// generation updates only its own (now-unread) cache entry and can never
	// contaminate the current generation's `data`.
	const [resolveGeneration, setResolveGeneration] = useState(0);
	// Dedupes reprocessing the SAME resolve response object across re-renders
	// that don't carry new data (e.g. a `pendingIds` change). Deliberately
	// reset to `undefined` on every scope change (see the row-key effect
	// below) rather than compared once and left standing — keying by object
	// identity ALONE, forever, is wrong: navigating page/search A -> B -> back
	// to A within the default 30s staleTime (router.tsx) makes TanStack Query
	// hand back the IDENTICAL cached object for A a second time, and a plain
	// `data === lastApplied` check that never resets would then skip
	// reprocessing — leaving A's rows stuck disabled even though an
	// authoritative cached answer exists (step4b-r3-rereview finding 1(A)).
	const appliedResolveDataRef = useRef<unknown>(undefined);
	const previousScopeKeyRef = useRef<string>('');
	// Mirrors `pendingIds` for the scope-prune effect below, which must read
	// the LATEST pending set without retriggering on every pending change
	// (step4b-r3-rereview finding 1(B)).
	const pendingIdsRef = useRef<Set<string>>(new Set());

	const controller = useTableController({
		search,
		onSearchChange: setSearch,
		defaultSort: ASSIGN_CANDIDATES_DEFAULT_SORT,
		defaultSize: ASSIGN_CANDIDATES_DEFAULT_SIZE,
	});

	const usersQuery = useStaffTenantUsersQuery(
		{
			...assignCandidatesQuery(tenantId, search).variables,
			// The cursor lives in React state: the loader warms the first page.
			cursor: controller.apiVariables.cursor,
		},
		{ enabled: isOpen && tenantId.length > 0 },
	);

	const rows = useMemo(
		() => toStaffTenantUserRows(usersQuery.data?.data),
		[usersQuery.data?.data],
	);
	const rowAccountIds = useMemo(
		() => rows.map((row) => row.userAccountId),
		[rows],
	);
	const rowAccountIdsKey = rowAccountIds.join(',');

	// A new drawer target (different tenant/role) must start from a blank
	// slate — never show a previous role's resolved/optimistic state while
	// the new role's own resolve read is still in flight. The three state
	// sets are reset during render (the "adjusting state on prop change"
	// pattern) so the stale value is never committed to the DOM, instead of a
	// prop-change effect that would flash one stale frame
	// (react-doctor no-adjust-state-on-prop-change). No generation bump is
	// needed here: `tenantId`/`roleId` are themselves part of the resolve
	// query's key, so a different role already produces a brand-new cache
	// entry on its own. `pendingIdsRef` is intentionally not reset here — it is
	// mirrored from `pendingIds` by the effect below.
	const [scope, setScope] = useState({ tenantId, roleId });
	if (scope.tenantId !== tenantId || scope.roleId !== roleId) {
		setScope({ tenantId, roleId });
		setAssignedIds(new Set());
		setResolvedIds(new Set());
		setPendingIds(new Set());
	}

	// preload-exempt: resolves the roles of user ids selected on the page
	const resolutionQuery = useStaffTenantRoleMemberAssignmentResolutionQuery(
		{
			tenantId,
			roleId,
			userAccountIds: rowAccountIds,
			generation: resolveGeneration,
		},
		{
			enabled:
				isOpen &&
				tenantId.length > 0 &&
				roleId.length > 0 &&
				rowAccountIds.length > 0,
		},
	);

	// Keeps `pendingIdsRef` current for the scope-prune effect below, without
	// making that effect re-run on every pending-set change (it must stay
	// keyed ONLY on `rowAccountIdsKey`).
	useEffect(() => {
		pendingIdsRef.current = pendingIds;
	}, [pendingIds]);

	// Scope resolved truth to the CURRENT result key (step4b-rereview MAJOR
	// 2): when the candidate page/search changes the row-account-id set,
	// prune local state down to the intersection with the new set instead of
	// letting ids from a previous page/search linger as "resolved" (and
	// therefore actionable) after they're no longer even in view.
	//
	// `pendingIds` is DELIBERATELY EXCLUDED from this prune (step4b-r3-rereview
	// finding 1(B)): an in-flight write is a live operation, not stale display
	// state, and must survive its row scrolling out of view. Pruning it forgets
	// the operation — if the row returns before the mutation settles, the
	// switch could re-enable from cached pre-write data and permit a duplicate
	// write. `assignedIds`/`resolvedIds` retain a pending id's entry too (via
	// the union below) so the optimistic value stays visible instead of
	// flashing back to an empty/default state while away.
	//
	// Resetting `appliedResolveDataRef` here (step4b-r3-rereview finding 1(A))
	// is what makes returning to a previously-visited scope work: without it,
	// the dedup ref would still be pointing at the exact object this scope's
	// resolve query already resolved to (TanStack Query serves the identical
	// cached object within staleTime), and the merge effect below would treat
	// it as "already applied" and skip — even though THIS scope's local state
	// was just pruned away by the block above. Resetting to `undefined` forces
	// the merge effect to re-derive `resolvedIds`/`assignedIds` from whatever
	// `resolutionQuery.data` is available for the CURRENT scope, cached or not.
	useEffect(() => {
		// A target change (tenant/role) is as much a scope change as a new
		// candidate page: both reset the dedup ref and prune local state.
		const scopeKey = `${tenantId}:${roleId}:${rowAccountIdsKey}`;
		if (previousScopeKeyRef.current === scopeKey) {
			return;
		}
		previousScopeKeyRef.current = scopeKey;
		appliedResolveDataRef.current = undefined;

		const currentIds = new Set(rowAccountIdsKey.split(',').filter(Boolean));
		const keep = (id: string): boolean =>
			currentIds.has(id) || pendingIdsRef.current.has(id);
		setAssignedIds((current) => new Set([...current].filter(keep)));
		setResolvedIds((current) => new Set([...current].filter(keep)));
	}, [tenantId, roleId, rowAccountIdsKey]);

	useEffect(() => {
		const data = resolutionQuery.data;
		if (!data || data === appliedResolveDataRef.current) {
			// The scope-prune effect above resets `appliedResolveDataRef` to
			// `undefined` on every row-account-id-set change, so this dedup only
			// ever skips a genuine no-op re-render WITHIN the same scope — it
			// never suppresses reapplying cached data after returning to a
			// previously-visited scope (step4b-r3-rereview finding 1(A)).
			return;
		}
		appliedResolveDataRef.current = data;

		const assignmentMap = toStaffTenantRoleMemberAssignmentMap(data);

		setAssignedIds((current) =>
			applyResolvedAssignments(current, assignmentMap, pendingIds),
		);
		setResolvedIds((current) =>
			withMembers(current, Object.keys(assignmentMap)),
		);
	}, [resolutionQuery.data, pendingIds]);

	const setPending = (userAccountId: string, isPending: boolean): void => {
		setPendingIds((current) => withMember(current, userAccountId, isPending));
	};

	const setAssigned = (userAccountId: string, isAssigned: boolean): void => {
		setAssignedIds((current) => withMember(current, userAccountId, isAssigned));
	};

	const handleToggle = async (
		row: StaffTenantUserRow,
		checked: boolean,
	): Promise<void> => {
		const userAccountId = row.userAccountId;
		setPending(userAccountId, true);
		setAssigned(userAccountId, checked);

		try {
			await (checked ? assignMember : unassignMember).mutateAsync({
				tenantId,
				roleId,
				userAccountId,
			});
		} catch (error) {
			// Revert the optimistic flip — the mutation's global feedback owner
			// (router.tsx's MutationCache) already surfaces the failure toast,
			// including the MaxRolesPerUserExceeded cap and 403 cases, via
			// the centralized failure->message path.
			setAssigned(userAccountId, !checked);
			setPending(userAccountId, false);

			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
			}
			return;
		}

		setPending(userAccountId, false);
		// Bump the resolve generation so the NEXT resolve fetch is issued under
		// a brand-new query key, guaranteed to reflect at least this commit —
		// any still-in-flight fetch from a previous generation can only ever
		// update its own (now-unread) cache entry (step4b-rereview MAJOR 2).
		setResolveGeneration((generation) => generation + 1);
		// Invalidates the whole staff-tenants scope, which nests the Members-tab
		// roster, the role's `userAccountCount`, and the tenant users list —
		// every other real, currently-observable side effect of a toggle.
		await invalidateAllStaffTenantScopes(queryClient);
	};

	return {
		controller,
		usersQuery,
		rows,
		resolutionQuery,
		assignedIds,
		resolvedIds,
		pendingIds,
		handleToggle,
	};
};
