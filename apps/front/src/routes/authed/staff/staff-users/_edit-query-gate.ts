import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

type GatedQuery = {
	isError: boolean;
	isPending: boolean;
	error: unknown;
	refetch: () => void;
};

export type StaffUserEditGate =
	| { kind: 'logout' }
	| { kind: 'loading' }
	| { kind: 'error'; error: unknown; retry: () => void }
	| { kind: 'ready' };

/**
 * Decides which full-page state the edit screen shows before the form:
 * logout, loading, the first failed query, or the form itself.
 * `roles` only blocks on its first load (`hasLoadedRoles`), so a role search
 * refetch never flashes the page loader.
 */
export const resolveStaffUserEditGate = ({
	details,
	assignedRoles,
	roles,
	hasLoadedRoles,
	shouldLogout,
}: {
	details: GatedQuery;
	assignedRoles: GatedQuery;
	roles: GatedQuery;
	hasLoadedRoles: boolean;
	shouldLogout: boolean;
}): StaffUserEditGate => {
	const queries = [details, assignedRoles, roles];
	const mustLogout = queries.some(
		(query) => query.isError && shouldLogoutForFailure(query.error),
	);
	if (mustLogout || shouldLogout) {
		return { kind: 'logout' };
	}

	if (
		details.isPending ||
		assignedRoles.isPending ||
		(roles.isPending && !hasLoadedRoles)
	) {
		return { kind: 'loading' };
	}

	const failed = queries.find((query) => query.isError);
	if (failed) {
		return {
			kind: 'error',
			error: failed.error,
			retry: () => failed.refetch(),
		};
	}

	return { kind: 'ready' };
};
