import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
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
	toStaffDeadLetterRows,
	useStaffDeadLetterDetailsQuery,
	useStaffDeadLettersQuery,
	type StaffDeadLetterRow,
	staffJobsApi,
} from '~/lib/query/staff-jobs';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { DeadLetterDrawer } from './_dead-letter-drawer';
import { DeadLetterRequeueDialog } from './_dead-letter-requeue-dialog';
import { jobLabel } from './_job-catalogue';
import {
	deadLetterColumns,
	deadLetterFilters,
	deadLetterMobileCard,
	deadLetterTotals,
	exportJobRows,
} from './_jobs-list-config';
import {
	buildJobFamilyCounts,
	useJobsOverview,
	type JobsOverview,
} from './_jobs-overview';
import {
	buildJobsPanelGroups,
	jobsSectionPath,
	type JobsSection,
} from './_jobs-panel';
import { DeadLetterRowActions } from './_jobs-row-actions';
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
import { useDeadLetterRequeue } from './_use-dead-letter-requeue';

const DEFAULT_SORT = { id: 'failed_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

const splitFilter = (value: string | undefined): string[] =>
	value ? value.split(',') : [];

/** The page's queries, declared once: the loader warms them and the page reads
 * the same variables. The loader takes the first page (no cursor, decision 4).
 * The row-drawer detail query is not here: it is enabled only while a row is
 * open. `overviewDeadLetters`, `queue` and `systemJobs` feed `useJobsOverview`,
 * which reads each one's whole-collection counts (`size: 1`). */
const deadLetterQueries = ({
	search,
}: {
	search: StaffJobsListSearchParams;
}) => ({
	deadLetters: {
		options: staffJobsApi.deadLetters,
		variables: {
			q: search.q,
			externalStateStatus: search.externalStateStatus,
			jobType: search.jobType,
			tenantId: search.tenantId,
			size: resolveSize(search, DEFAULT_SIZE),
		},
	},
	overviewDeadLetters: {
		options: staffJobsApi.deadLetters,
		variables: { size: 1 },
	},
	queue: {
		options: staffJobsApi.queue,
		variables: { size: 1 },
	},
	systemJobs: {
		options: staffJobsApi.systemJobs,
		variables: { size: 1 },
	},
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
});

const buildDeadLetterFilterCounts = (
	globalCounts: JobsOverview['deadLetterCounts'],
) => ({
	state: {
		open: globalCounts?.open ?? null,
		triaged: globalCounts?.triaged ?? null,
		requeued: globalCounts?.requeued ?? null,
	},
	family: buildJobFamilyCounts(
		globalCounts?.byJobType?.map((row) => ({
			key: row.jobType,
			count: row.count ?? 0,
		})),
	),
});

const useDeadLetterFilters = (
	search: StaffJobsListSearchParams,
	onSearchChange: ReturnType<typeof useTableSearchNavigate>,
) => {
	const filtersValue: ListFiltersValue = {
		state: splitFilter(search.state),
		family: splitFilter(search.family),
	};

	const setFilters = (next: ListFiltersValue): void => {
		onSearchChange({
			state: (next.state ?? []).join(',') || undefined,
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

	return { filtersValue, setFilters, onShortcut };
};

const StaffJobsDeadLetterPage = () => {
	const { t, i18n } = useTranslation(['staff-jobs', 'common']);
	const locale = i18n?.language ?? 'en';
	const permissions = useStaffJobPermissions();
	const requeue = useDeadLetterRequeue({ permissions, t });
	const [inspected, setInspected] = useState<StaffDeadLetterRow | null>(null);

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

	const queries = deadLetterQueries({ search });
	const query = useStaffDeadLettersQuery({
		...queries.deadLetters.variables,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	});
	const rows = toStaffDeadLetterRows(query.data?.data);
	useRetreatFromEmptyPage(controller.cursor, query, rows.length);
	const overview = useJobsOverview();
	const counts = query.data?.counts;
	const filterCounts = buildDeadLetterFilterCounts(overview.deadLetterCounts);

	// preload-exempt: enabled only while a row drawer is open
	const detailQuery = useStaffDeadLetterDetailsQuery(inspected?.id);
	const { filtersValue, setFilters, onShortcut } = useDeadLetterFilters(
		search,
		onSearchChange,
	);
	const columns = deadLetterColumns(t, locale);

	const onSection = (section: JobsSection): void => {
		void navigate({ to: jobsSectionPath(section) });
	};

	// `totalCount`/`counts` describe the whole filtered collection (#2301).
	const countsKnown = query.data !== undefined;

	const queryError = query.error;
	if (shouldLogoutForFailure(queryError)) {
		return <LogoutRedirect />;
	}

	if (requeue.shouldLogout) {
		return <LogoutRedirect />;
	}

	// Rights that failed to load are unknown, not refused: the entry stays, greyed.
	const permissionsDenied = !permissions.loadError && !permissions.canRequeue;

	return (
		<ListPage
			pageIndex={controller.cursor.pageIndex}
			testId="staff-jobs-dead-letter-table"
			ariaLabel={t('dl-page-title')}
			title={t('dl-page-title')}
			searchPlaceholder={t('jobs-search-placeholder')}
			rows={rows}
			columns={columns}
			defaultColumns={[
				'type',
				'what',
				'state',
				'org',
				'attempts',
				'error',
				'failedAt',
			]}
			lockedColumn="type"
			sorting={toSortingState(controller.sort)}
			onSortingChange={(next) =>
				controller.onSortChange(fromSortingState(next))
			}
			q={search.q ?? ''}
			onSearch={(next) => onSearchChange({ q: next, cursor: undefined })}
			filters={deadLetterFilters(t)}
			filtersValue={filtersValue}
			onFiltersChange={setFilters}
			addressFilters={{
				count:
					Number(Boolean(search.jobType)) +
					Number(Boolean(search.tenantId)) +
					Number(Boolean(search.externalStateStatus)),
				onClear: () =>
					onSearchChange({
						jobType: undefined,
						tenantId: undefined,
						externalStateStatus: undefined,
					}),
			}}
			countsKnown={countsKnown}
			emptyText={t('dl-empty-description')}
			locale={locale}
			cards={<JobsStatCards overview={overview} t={t} />}
			totals={deadLetterTotals(t, counts)}
			panelGroups={buildJobsPanelGroups({
				t,
				current: 'dead',
				overview,
				filterCounts,
				filters: deadLetterFilters(t),
				filtersValue,
				onSection,
				onShortcut,
			})}
			onOpen={(row) => setInspected(row)}
			openLabel={(row) =>
				t('common:list-open-row', { name: jobLabel(t, row.jobType) })
			}
			rowLabel={(row) => jobLabel(t, row.jobType)}
			mobileCard={deadLetterMobileCard(t)}
			renderActions={(row) => (
				<DeadLetterRowActions
					row={row}
					t={t}
					onInspect={setInspected}
					onRequeue={requeue.setTarget}
					permissionsPending={permissions.isPending || permissions.loadError}
					permissionsDenied={permissionsDenied}
					explanation={pickPermissionReason(permissions, {
						checking: t('action-permission-checking'),
						unverified: t('action-permission-unverified'),
						denied: t('action-permission-denied'),
					})}
				/>
			)}
			onExport={() =>
				exportJobRows(rows, columns, t, 'jobs-export-dead', locale)
			}
			query={query}
			footer={
				rows.length > 0 ? (
					<DataTableCursorFooter
						testId="staff-jobs-dead-letter-table"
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
				<>
					<DeadLetterRequeueDialog
						target={requeue.target}
						note={requeue.note}
						error={requeue.error}
						isPending={requeue.isPending}
						onNoteChange={requeue.setNote}
						onConfirm={() => void requeue.confirm()}
						onOpenChange={requeue.onOpenChange}
						t={t}
					/>
					<DeadLetterDrawer
						row={inspected}
						query={detailQuery}
						locale={locale}
						onClose={() => setInspected(null)}
						t={t}
					/>
				</>
			}
		/>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/jobs/dead-letter')({
	staticData: {
		i18nNamespaces: ['staff-jobs'],
		pageOwnsSecondaryPanel: true,
		crumbs: () => [
			{ kind: 'label', labelKey: 'nav-staff-jobs', to: '/staff/jobs' },
			{ kind: 'label', labelKey: 'nav-staff-jobs-dead-letter' },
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
			deadLetterQueries({
				// `validateSearch` stores the wire shape (CSV filters); the page
				// re-parses it, so the loader does too.
				search: parseStaffJobsListSearchParams(
					deps as StaffJobsListSearchParamInput,
				),
			}),
		);
	},
	component: StaffJobsDeadLetterPage,
});
