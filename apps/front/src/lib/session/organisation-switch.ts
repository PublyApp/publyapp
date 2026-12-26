import type { QueryClient } from '@tanstack/react-query';
import { setSelectedTenantId } from '~/lib/hooks/use-selected-tenant-id';

declare module '@tanstack/react-router' {
	interface HistoryState {
		organisationSwitch?: SwitchMark;
	}
}

/** The one switch that may still be applied: a Back to an older entry that
 * carries a stale mark never changes the organisation. */
let pendingSwitchId: string | null = null;
let switchCount = 0;

type SwitchMark = { id: string; tenantId: string };
type Navigate = (options: {
	to: '/tenant/account';
	replace?: boolean;
	state: { organisationSwitch: SwitchMark };
}) => Promise<void>;

/**
 * The one way to enter an organisation (the picker and the switcher). The
 * navigation goes first: a page with unsaved text asks before it is left, and
 * only a navigation that goes through applies the choice
 * (`applyOrganisationSwitch`, from the route's `beforeLoad`). On Stay nothing
 * has changed.
 */
export const goToOrganisation = (
	navigate: Navigate,
	tenantId: string,
	options: { replace?: boolean } = {},
) => {
	switchCount += 1;
	const id = `${Date.now()}-${switchCount}`;
	pendingSwitchId = id;

	return navigate({
		to: '/tenant/account',
		replace: options.replace,
		state: { organisationSwitch: { id, tenantId } },
	});
};

/** Applies the choice of the navigation being loaded, once. */
export const applyOrganisationSwitch = ({
	state,
	preload,
}: {
	state: { organisationSwitch?: SwitchMark };
	preload: boolean;
}): void => {
	const mark = state.organisationSwitch;
	if (preload || mark === undefined || mark.id !== pendingSwitchId) {
		return;
	}
	pendingSwitchId = null;
	setSelectedTenantId(mark.tenantId);
};

/** Drops what was read for an organisation that is no longer shown: its pages
 * are gone, so nothing of it can come back from the cache. */
export const dropOrganisationQueries = (
	queryClient: QueryClient,
	tenantId: string,
): void => {
	queryClient.removeQueries({
		predicate: ({ queryKey }) =>
			queryKey[0] === 'tenant' && JSON.stringify(queryKey).includes(tenantId),
	});
};
