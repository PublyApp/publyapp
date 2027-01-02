import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { ListPage } from '~/components/list/list-page';
import type { ListFiltersValue } from '~/components/list/list-types';
import { DataTableCursorFooter } from '~/components/table/data-table-chrome';
import {
	fromSortingState,
	toSortingState,
} from '~/components/table/sort-descriptor';
import { useRetreatFromEmptyPage } from '~/components/table/use-retreat-from-empty-page';
import {
	resolveSize,
	useTableController,
} from '~/components/table/use-table-controller';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	toStaffSystemJobDefinitionRows,
	useStaffSystemJobDefinitionsQuery,
	staffJobsApi,
} from '~/lib/query/staff-jobs';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { jobLabel } from './_job-catalogue';
import {
	exportJobRows,
	systemJobColumns,
	systemJobFilters,
	systemJobMobileCard,
	systemJobTotals,
} from './_jobs-list-config';
import { buildJobFamilyCounts, useJobsOverview } from './_jobs-overview';
import {
	buildJobsPanelGroups,
	jobsSectionPath,
	type JobsSection,
} from './_jobs-panel';
import { SystemJobRowActions } from './_jobs-row-actions';
import { JobsStatCards } from './_jobs-stat-cards';
import {
	buildStaffJobsCursorResetKey,
	parseStaffJobsListSearchParams,
	serializeStaffJobsListSearchParams,
	type StaffJobsListSearchParamInput,
	type StaffJobsListSearchParams,
} from './_list-search-params';
import { pickPermissionReason } from './_permission-reason';
import { useStaffJobPermissions } from './_permissions';
import { SystemCronDialog } from './_system-cron-dialog';
import { useSystemJobActions } from './_use-system-job-actions';

const DEFAULT_SORT = { id: 'updated_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

const splitFilter = (value: string | undefined): string[] =>
	value ? value.split(',') : [];

/** The page's four queries, declared once: the loader warms them and the page
 * reads the same variables. The loader takes the first page (no cursor,
 * decision 4). `useJobsOverview` reads each of the three lists' whole-collection
 * counts (`size: 1`), so those three keys (this list's own included) are pinned. */
const staffSystemJobsQueries = ({
	search,
}: {
	search: StaffJobsListSearchParams;
}) => {
	const enabledFilters = splitFilter(search.isEnabled);
	// The API takes one boolean, so two selected values mean "no server
	// filter"; the generic list still applies both (i.e. everything).
	const serverEnabled =
		enabledFilters.length === 1 ? enabledFilters[0] : undefined;

	return {
		systemJobs: {
			options: staffJobsApi.systemJobs,
			variables: {
				q: search.q,
				isEnabled: serverEnabled,
				size: resolveSize(search, DEFAULT_SIZE),
			},
		},
		systemJobsOverview: {
			options: staffJobsApi.systemJobs,
			variables: { size: 1 },
		},
		queue: {
			options: staffJobsApi.queue,
			variables: { size: 1 },
		},
		deadLetters: {
			options: staffJobsApi.deadLetters,
			variables: { size: 1 },
		},
		permissions: {
			options: staffPermissionsApi.effective,
			variables: undefined,
		},
	};
};

const StaffJobsSystemJobsPage = () => {
	const { t, i18n } = useTranslation(['staff-jobs', 'common']);
	const locale = i18n?.language ?? 'en';
	const queryClient = useQueryClient();
	const permissions = useStaffJobPermissions();
	const [shouldLogout, setShouldLogout] = useState(false);
	const onSessionExpired = useCallback(() => setShouldLogout(true), []);
	const actions = useSystemJobActions({
		t,
		permissions,
		queryClient,
		onSessionExpired,
	});

	const search = parseStaffJobsListSearchParams(
		Route.useSearch() as StaffJobsListSearchParamInput,
	);
	const navigate = Route.useNavigate();
	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeStaffJobsListSearchParams,
	);

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: buildStaffJobsCursorResetKey(search),
	});

	const enabledFilters = splitFilter(search.isEnabled);
	const queries = staffSystemJobsQueries({ search });
	const query = useStaffSystemJobDefinitionsQuery({
		...queries.systemJobs.variables,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	});
	const rows = toStaffSystemJobDefinitionRows(query.data?.data);
	useRetreatFromEmptyPage(controller.cursor, query, rows.length);
	const overview = useJobsOverview();
	const counts = query.data?.counts;
	const globalCounts = overview.systemJobCounts;
	const filterCounts = {
		state: {
			true: globalCounts?.enabled ?? null,
			false: globalCounts?.disabled ?? null,
		},
		family: buildJobFamilyCounts(
			globalCounts?.byJobKey?.map((row) => ({
				key: row.jobKey,
				count: row.count ?? 0,
			})),
		),
	};

	const filtersValue: ListFiltersValue = {
		state: enabledFilters,
		family: splitFilter(search.family),
	};
	// Rights that failed to load are unknown, not refused: the entries stay, greyed.
	const updateDenied =
		!permissions.loadError && !permissions.canUpdateSystemJob;
	const triggerDenied =
		!permissions.loadError && !permissions.canTriggerSystemJob;
	const explanation = pickPermissionReason(permissions, {
		checking: t('action-permission-checking'),
		unverified: t('action-permission-unverified'),
		denied: t('action-permission-denied'),
	});
	const columns = systemJobColumns(t, locale, {
		permissionsPending: permissions.isPending,
		updateDenied: permissions.loadError || !permissions.canUpdateSystemJob,
		isTogglePending: actions.enabledPending,
		explanation,
		onToggleEnabled: actions.onToggleEnabled,
	});

	const setFilters = (next: ListFiltersValue): void => {
		onSearchChange({
			isEnabled: (next.state ?? []).join(',') || undefined,
			family: (next.family ?? []).join(',') || undefined,
			cursor: undefined,
		});
	};

	const onShortcut = (key: string, value: string): void => {
		const next: ListFiltersValue = { state: [], family: [] };
		if (!(filtersValue[key] ?? []).includes(value)) {
			next[key] = [value];
		}
		setFilters(next);
	};

	const onSection = (section: JobsSection): void => {
		void navigate({ to: jobsSectionPath(section) });
	};

	// `totalCount`/`counts` describe the whole filtered collection (#2301).
	const countsKnown = query.data !== undefined;

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<ListPage
			pageIndex={controller.cursor.pageIndex}
			testId="staff-jobs-system-table"
			ariaLabel={t('system-page-title')}
			title={t('system-page-title')}
			searchPlaceholder={t('jobs-search-placeholder')}
			rows={rows}
			columns={columns}
			defaultColumns={['type', 'what', 'state', 'cron', 'last', 'updatedAt']}
			lockedColumn="type"
			sorting={toSortingState(controller.sort)}
			onSortingChange={(next) =>
				controller.onSortChange(fromSortingState(next))
			}
			q={search.q ?? ''}
			onSearch={(next) => onSearchChange({ q: next, cursor: undefined })}
			filters={systemJobFilters(t)}
			filtersValue={filtersValue}
			onFiltersChange={setFilters}
			countsKnown={countsKnown}
			emptyText={t('system-empty-description')}
			locale={locale}
			cards={<JobsStatCards overview={overview} t={t} />}
			totals={systemJobTotals(t, counts)}
			panelGroups={buildJobsPanelGroups({
				t,
				current: 'system',
				overview,
				filterCounts,
				filters: systemJobFilters(t),
				filtersValue,
				onSection,
				onShortcut,
			})}
			onOpen={actions.openCronDialog}
			openLabel={() => t('action-edit-cron')}
			rowLabel={(row) => jobLabel(t, row.jobKey)}
			mobileCard={systemJobMobileCard(t)}
			renderActions={(row) => (
				<SystemJobRowActions
					row={row}
					t={t}
					permissionsPending={permissions.isPending || permissions.loadError}
					updateDenied={updateDenied}
					triggerDenied={triggerDenied}
					explanation={explanation}
					onEditCron={actions.openCronDialog}
					onTriggerNow={actions.onTriggerNow}
				/>
			)}
			onExport={() =>
				exportJobRows(rows, columns, t, 'jobs-export-system', locale)
			}
			query={query}
			footer={
				rows.length > 0 ? (
					<DataTableCursorFooter
						testId="staff-jobs-system-table"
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
					/>
				) : null
			}
			after={
				<SystemCronDialog
					dialog={actions.cronDialog}
					isPending={actions.cronPending}
					onDraftChange={actions.updateDraft}
					onConfirm={actions.confirmCron}
					onOpenChange={(open) => {
						if (!open) {
							actions.closeCronDialog();
						}
					}}
					t={t}
				/>
			}
		/>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/jobs/system-jobs')({
	staticData: {
		i18nNamespaces: ['staff-jobs'],
		pageOwnsSecondaryPanel: true,
		crumbs: () => [
			{ kind: 'label', labelKey: 'nav-staff-jobs', to: '/staff/jobs' },
			{ kind: 'label', labelKey: 'nav-staff-jobs-system' },
		],
	},
	validateSearch: (search) =>
		serializeStaffJobsListSearchParams(
			parseStaffJobsListSearchParams(search as StaffJobsListSearchParamInput),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		preloadRouteQueries(
			context.queryClient,
			staffSystemJobsQueries({
				// `validateSearch` stores the wire shape (CSV filters); the page
				// re-parses it, so the loader does too.
				search: parseStaffJobsListSearchParams(
					deps as StaffJobsListSearchParamInput,
				),
			}),
		);
	},
	component: StaffJobsSystemJobsPage,
});
