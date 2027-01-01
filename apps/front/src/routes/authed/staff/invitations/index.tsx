import { IconPlus } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { ListPage } from '~/components/list/list-page';
import type { ListFiltersValue } from '~/components/list/list-types';
import type { KnownInvitationStatus } from '~/components/members/invitation-status';
import {
	DataTableCursorFooter,
	SELECTION_LOCKED_TITLE_KEY,
} from '~/components/table/data-table-chrome';
import { FloatingSelectionBar } from '~/components/table/floating-selection-bar';
import {
	fromSortingState,
	toSortingState,
} from '~/components/table/sort-descriptor';
import { useRetreatFromEmptyPage } from '~/components/table/use-retreat-from-empty-page';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	useTableController,
} from '~/components/table/use-table-controller';
import {
	STAFF_INVITATION_PERMISSION,
	type StaffRights,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import { staffInvitationsApi } from '~/lib/query/staff-invitations';
import { staffRolesApi } from '~/lib/query/staff-roles';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';
import { StaffListExportSelectedButton } from '~/routes/authed/staff/staff-list-export-selected';
import { formatDateTime } from '~/utils/format-time';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { buildListSelection, selectedListIds } from '../_staff-list-selection';
import {
	buildStaffTeamPanelGroups,
	useStaffTeamOverview,
} from '../_staff-list-team';
import {
	ROLE_ID_PATTERN,
	ROLES_LOOKUP_VARIABLES,
	useInvitationsListQuery,
	useInvitationRoleFilter,
	useRoleFilterUrlRewrite,
} from './_invitations-data';
import { invitationColumns } from './_invitations-list-columns';
import {
	buildInvitationFilters,
	buildInvitationListCounts,
	buildRoleNames,
	toInvitationRoleChoices,
	buildInvitationMobileCard,
	buildInvitationTotals,
	DEFAULT_INVITATION_COLUMNS,
	exportInvitationRows,
} from './_invitations-list-config';
import { InvitationsStatCards } from './_invitations-list-stat-cards';
import { InvitationsListBulkActions } from './_list-bulk-actions';
import {
	getInvitationStatusLabelKey,
	parseInvitationListSearchParams,
	parseInvitationRoleFilter,
	parseInvitationStatusFilter,
	serializeInvitationListSearchParams,
	serializeInvitationRoleFilter,
	serializeInvitationStatusFilter,
	toStaffInvitationRows,
	type InvitationListSearchParamInput,
	type InvitationListSearchParams,
} from './list-helpers';
import { InvitationRowActions } from './table-columns';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

/** The page's list query, declared once: the loader warms it and the page reads
 * the same variables. The loader takes the first page (no cursor, decision 4). */
const staffInvitationsQueries = ({
	search,
}: {
	search: InvitationListSearchParams;
}) => ({
	invitations: {
		options: staffInvitationsApi.list,
		variables: {
			...buildTableApiVariables(search, DEFAULT_SORT, DEFAULT_SIZE),
			status: search.status,
			// Role ids (CSV), filtered by the API so it spans every page.
			// Only well-formed ids: an old bookmark holding a role name must not
			// turn the whole list into a 422.
			roleId:
				parseInvitationRoleFilter(search.role)
					.filter((value) => ROLE_ID_PATTERN.test(value))
					.join(',') || undefined,
		},
	},
	roles: {
		options: staffRolesApi.list,
		variables: ROLES_LOOKUP_VARIABLES,
	},
	// The row and bulk actions read the viewer's rights.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
});

/** « Invite a member » only with the create permission. */
const toInviteMemberAction = (rights: StaffRights, label: string) =>
	rights.can(STAFF_INVITATION_PERMISSION.create)
		? { label, icon: IconPlus, to: '/staff/invitations/new' as const }
		: undefined;

const StaffInvitationsPage = () => {
	const { t, i18n } = useTranslation('common');
	// The row and bulk actions follow the viewer's rights (warmed by the loader).
	const rights = useStaffRights();
	const { t: tInvitations } = useTranslation('staff-invitations');
	const navigate = Route.useNavigate();
	const search = Route.useSearch() as InvitationListSearchParams;
	const [shouldLogout, setShouldLogout] = useState(false);
	const selectedStatuses = parseInvitationStatusFilter(search.status);
	const selectedRoleValues = parseInvitationRoleFilter(search.role);
	const roleFilter = useInvitationRoleFilter(selectedRoleValues);
	const { rolesLookup, latchedFacet, idsCsv: roleIdsCsv } = roleFilter;
	const selectedRoles = roleFilter.ids;

	const handleListSearchNavigate = (navigateOptions: {
		search: ReturnType<typeof serializeInvitationListSearchParams>;
		replace: boolean;
		resetScroll: false;
	}) => void navigate(navigateOptions);

	const onSearchChange = useTableSearchNavigate(
		handleListSearchNavigate,
		search,
		(next) =>
			serializeInvitationListSearchParams(next) as InvitationListSearchParams,
	);

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		// Every server-side filter resets the cursor: a page-2 cursor sent with a
		// new filter would skip into the middle of the filtered collection.
		cursorResetKey: `${search.status ?? ''}:${roleIdsCsv}`,
	});
	const queries = staffInvitationsQueries({ search });
	const listVariables = {
		...queries.invitations.variables,
		// Resolved in render from the URL values and the roles lookup, so the
		// request never goes out unfiltered while the URL is rewritten.
		roleId: roleIdsCsv || undefined,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	};
	// Fetch is held only while a name cannot resolve yet (lookup pending). The
	// display also stays held after a failed lookup until the facet resolves it.
	const query = useInvitationsListQuery(listVariables, {
		isFetchHeld: roleFilter.hasLegacyRoleName && !rolesLookup.settled,
		isDisplayHeld: roleFilter.unresolvedName && !rolesLookup.loaded,
	});
	if (latchedFacet === null && query.facetRoles !== null) {
		roleFilter.setLatchedFacet(
			query.facetRoles.map((role) => ({ id: role.roleId, name: role.name })),
		);
	}
	// The overview publishes these variables as the counter only while they
	// carry no filter/search; it owns that guard (see `_staff-list-team.tsx`).
	const team = useStaffTeamOverview({ invitations: listVariables });

	const rows = toStaffInvitationRows(query.data?.data);
	useRetreatFromEmptyPage(controller.cursor, query, rows.length);
	const selection = useRowSelection(rows.map((row) => row.id));
	const listSelection = buildListSelection(
		rows,
		selection,
		controller.search.resetDraftToCommitted,
	);
	const selectedIds = selectedListIds(rows, selection);

	// `totalCount`/`counts` cover the whole filtered collection (issue #2301).
	const countsKnown = query.data !== undefined;
	// The role facet is the API's whole-collection `counts.roleCounts` (an
	// invitation holding several roles counts once in each), not the page.
	const roleChoices = toInvitationRoleChoices(query.data?.counts?.roleCounts);
	// A selected id's name comes from the full roles list, so it stays put while
	// its request loads and when another filter drops it from the facet.
	const roleNames = buildRoleNames(latchedFacet, rolesLookup.roles);

	useRoleFilterUrlRewrite({
		values: selectedRoleValues,
		ids: roleFilter.ids,
		canRewrite: roleFilter.canRewrite,
		search,
	});

	const listCounts = buildInvitationListCounts(
		team.invitationCounts,
		roleChoices,
	);

	const onSessionExpired = useCallback(() => setShouldLogout(true), []);
	const navigateToTeam = useCallback(
		(
			toBe:
				| '/staff/staff-users'
				| '/staff/invitations'
				| '/staff/roles'
				| '/staff/audit-logs',
		) => {
			void navigate({ to: toBe });
		},
		[navigate],
	);

	const filtersValue: ListFiltersValue = {
		status: selectedStatuses,
		role: selectedRoles,
	};

	const setFilters = (next: ListFiltersValue): void => {
		selection.clearSelection();
		onSearchChange({
			status: serializeInvitationStatusFilter(
				(next.status ?? []) as KnownInvitationStatus[],
			),
			role: serializeInvitationRoleFilter(next.role ?? []),
			cursor: undefined,
		});
	};

	const queryError = query.error;
	if (queryError !== null && shouldLogoutForFailure(queryError)) {
		return <LogoutRedirect />;
	}

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<ListPage
			pageIndex={controller.cursor.pageIndex}
			testId="staff-invitations-table"
			ariaLabel={t('staff-invitations')}
			title={t('invitations')}
			rows={rows}
			columns={invitationColumns(t, i18n.language)}
			defaultColumns={[...DEFAULT_INVITATION_COLUMNS]}
			lockedColumn="email"
			sorting={toSortingState(controller.sort)}
			onSortingChange={(next) =>
				controller.onSortChange(fromSortingState(next))
			}
			searchPlaceholder={t('common:search-invitations')}
			q={search.q ?? ''}
			onSearch={(next) => {
				if (selection.selectedCount > 0) {
					return;
				}
				onSearchChange({ q: next, cursor: undefined });
			}}
			filters={buildInvitationFilters(
				t,
				selectedRoles,
				roleChoices,
				roleNames,
				rolesLookup.settled,
			)}
			filtersValue={filtersValue}
			onFiltersChange={setFilters}
			counts={listCounts}
			countsKnown={countsKnown}
			emptyText={tInvitations('no-invitations-found')}
			locale={i18n.language}
			cards={<InvitationsStatCards counts={team.invitationCounts} t={t} />}
			totals={buildInvitationTotals(t, query.data?.counts)}
			panelGroups={buildStaffTeamPanelGroups(
				t,
				'invitations',
				team.counts,
				navigateToTeam,
			)}
			onOpen={(row) =>
				void navigate({
					to: '/staff/invitations/$invitationId',
					params: { invitationId: row.id },
				})
			}
			openLabel={(row) =>
				t('list-open-row', {
					name: row.email || t('invitation'),
				})
			}
			rowLabel={(row) => row.email || row.id}
			mobileCard={buildInvitationMobileCard(t, i18n.language)}
			selection={listSelection}
			renderActions={(row) => (
				<InvitationRowActions row={row} rights={rights} />
			)}
			onExport={() => exportInvitationRows(rows, t, i18n.language)}
			newAction={toInviteMemberAction(rights, t('invite-member'))}
			query={query}
			footer={
				rows.length > 0 ? (
					<DataTableCursorFooter
						testId="staff-invitations-table"
						pageIndex={controller.cursor.pageIndex}
						size={controller.size}
						onSizeChange={controller.onSizeChange}
						pageRowCount={rows.length}
						hasPreviousPage={controller.cursor.hasPreviousPage}
						hasNextPage={query.data?.nextCursor != null}
						isPaginationPending={query.isFetching}
						onNextPage={() =>
							controller.cursor.onNextPage(query.data?.nextCursor ?? undefined)
						}
						onPreviousPage={controller.cursor.onPreviousPage}
						disabled={selection.isSelectionMode}
						disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
						variant="flat"
					/>
				) : null
			}
			bulkBar={
				<FloatingSelectionBar
					selectedCount={selection.selectedCount}
					visibleCount={rows.length}
					allVisibleSelected={
						rows.length > 0 && selectedIds.size === rows.length
					}
					onClear={selection.clearSelection}
					onSelectAllVisible={() =>
						selection.onSelectionChange(new Set(rows.map((row) => row.id)))
					}
				>
					<InvitationsListBulkActions
						rights={rights}
						rows={rows}
						selection={selection}
						onSessionExpired={onSessionExpired}
					/>
					<StaffListExportSelectedButton
						rows={rows}
						selection={selection}
						fileNamePrefix="staff-invitations"
						columns={[
							{ header: t('invitee'), getValue: (row) => row.email },
							{ header: t('roles'), getValue: (row) => row.roleName },
							{
								header: t('invited-by'),
								getValue: (row) => row.invitedByName,
							},
							{
								header: t('status'),
								getValue: (row) => t(getInvitationStatusLabelKey(row.status)),
							},
							{
								header: t('expires'),
								getValue: (row) => formatDateTime(row.expiresAt, i18n.language),
							},
						]}
					/>
				</FloatingSelectionBar>
			}
		/>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/invitations')({
	validateSearch: (search) =>
		parseInvitationListSearchParams(search as InvitationListSearchParamInput),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		preloadRouteQueries(
			context.queryClient,
			staffInvitationsQueries({ search: deps }),
		);
	},
	staticData: {
		i18nNamespaces: ['staff-invitations'],
		pageOwnsSecondaryPanel: true,
		crumbs: () => [{ kind: 'label', labelKey: 'nav-staff-invitations' }],
	},
	component: StaffInvitationsPage,
});
