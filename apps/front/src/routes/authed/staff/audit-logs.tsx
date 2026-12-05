import { IconUser } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { historyCategory } from '~/components/history/history-actions';
import { HistoryPage } from '~/components/history/history-page';
import type {
	HistoryCategory,
	HistoryEvent,
} from '~/components/history/history-types';
import type { ListPanelGroup } from '~/components/list/filter-panel';
import type { ListFiltersValue } from '~/components/list/list-types';
import { LocalizedDateInput } from '~/components/localized-date-input';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { DataTableCursorFooter } from '~/components/table/data-table';
import {
	buildTableApiVariables,
	useTableController,
} from '~/components/table/use-table-controller';
import { Button } from '~/components/ui/button';
import {
	preloadRouteQueries,
	type RouteQuerySpecEntry,
} from '~/lib/query/route-preload';
import {
	staffAuditLogActionsQueryOptions,
	staffAuditLogsQueryOptions,
	toStaffAuditLogRows,
	useAuditLogActionsQuery,
	useStaffAuditLogsQuery,
} from '~/lib/query/staff-audit-logs';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import type {
	AuditLogListCounts,
	GetAuditLogActionsResponse,
} from '@org/client-ts/models/index';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	buildStaffTeamPanelGroups,
	useStaffTeamOverview,
	type StaffTeamPath,
} from './_staff-list-team';
import { AuditLogExportDrawer } from './audit-logs/_audit-log-export-drawer';
import {
	buildAuditActionCatalog,
	buildAuditLogFilters,
	resolveAuditLogSelection,
	type AuditActionCatalog,
} from './audit-logs/_audit-log-history-filters';
import { AuditLogStatCards } from './audit-logs/_audit-log-stat-cards';
import {
	auditLogPeriodStart,
	buildAuditLogsCursorResetKey,
	parseAuditLogCategories,
	parseAuditLogsListSearchParams,
	selectAuditActorFilter,
	selectAuditSearchFilter,
	serializeAuditLogCategories,
	serializeAuditLogsListSearchParams,
	type AuditLogsListSearchParamInput,
	type AuditLogsListSearchParams,
} from './audit-logs/_list-search-params';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;
const TEST_ID = 'staff-audit-logs-history';

/** The page's two queries, declared once: the loader warms them and the page
 * reads the same variables. The loader takes the first page (no cursor,
 * decision 4). `catalog` is the action registry the page's own selection
 * resolves categories against; the loader reads the cached one, and when the
 * registry is cold it re-runs this spec once the registry lands, so a filtered
 * URL still warms the key the page will actually read. */
const auditLogsQueries = ({
	search,
	catalog,
}: {
	search: AuditLogsListSearchParams;
	catalog: AuditActionCatalog;
}) => {
	const selection = resolveAuditLogSelection({
		catalog,
		categories: parseAuditLogCategories(search.category),
		sensitivity: search.sensitivity === 'sensitive',
		startDate: search.period
			? auditLogPeriodStart(search.period)
			: search.startDate,
		endDate: search.period ? undefined : search.endDate,
	});

	const actions = {
		options: staffAuditLogActionsQueryOptions,
		variables: {},
	};
	const logs = {
		options: staffAuditLogsQueryOptions,
		variables: {
			...buildTableApiVariables(search, DEFAULT_SORT, DEFAULT_SIZE),
			unknownActor: search.unknownActor,
			actions: selection.actions?.split(','),
			startDate: selection.startDate,
			endDate: selection.endDate,
		},
	};

	// An impossible selection never reads `logs` (the page disables it), so the
	// loader must not warm the unfiltered entry either.
	const spec: Record<string, RouteQuerySpecEntry> = selection.impossible
		? { actions }
		: { actions, logs };

	return { actions, logs, spec };
};

const toHistoryEvents = (
	rows: ReturnType<typeof toStaffAuditLogRows>,
): HistoryEvent[] =>
	rows.map((row) => ({
		id: row.id,
		at: row.createdAt,
		actorName: row.userName,
		userId: row.userId,
		action: row.action,
		ipAddress: row.ipAddress,
		targetId: row.targetId,
	}));

/** The period value shown as active: a preset, a deep-linked custom range, or
 * nothing when the whole history is shown. */
const activePeriod = (search: AuditLogsListSearchParams): string[] => {
	if (search.period) {
		return [search.period];
	}
	if (search.startDate || search.endDate) {
		return ['custom'];
	}
	return [];
};

/** The panel's per-category counters, summed from the API's per-action
 * whole-history counts. */
const countAuditCategories = (
	counts: AuditLogListCounts | null | undefined,
) => {
	const categories: Record<string, number> = {};
	for (const row of counts?.byAction ?? []) {
		const category = historyCategory(row.action ?? null);
		categories[category] = (categories[category] ?? 0) + (row.count ?? 0);
	}
	return categories;
};

/** The panel's per-actor counters, from the API's actor facets (already
 * ranked by volume, so the panel needs no client-side sort). Each entry is a
 * filter: a known actor is searched by name, the unknown-account bucket on
 * the events without an actor. */
const buildActorPanelGroup = (
	counts: AuditLogListCounts | null | undefined,
	t: (key: string) => string,
	search: AuditLogsListSearchParams,
	onChange: (next: AuditLogsListSearchParams) => void,
): ListPanelGroup[] => [
	{
		key: 'audit-actors',
		title: t('common:history-filter-actors'),
		entries: (counts?.byActor ?? []).flatMap((actor) => {
			const name = actor.name?.trim() ?? '';
			if (name.length === 0) {
				return [];
			}
			const userId = actor.userId ?? null;
			// Translate the synthetic API labels for unknown/deleted actors.
			let label: string;
			if (userId === null) {
				label = t('common:history-unknown-account');
			} else if (name === '(deleted user)') {
				label = t('common:history-deleted-user');
			} else {
				label = name;
			}
			return [
				{
					key: `actor:${actor.userId ?? name}`,
					label,
					icon: <IconUser />,
					count: actor.count ?? 0,
					active: userId === null && search.unknownActor === true,
					onClick: () =>
						onChange({
							...search,
							...selectAuditActorFilter({ userId, name }, search),
							cursor: undefined,
						}),
				},
			];
		}),
	},
];

/** The toolbar's date range, split out of the page component (react-doctor
 * `no-giant-component`): same markup, same test ids. */
const DateRangeFilter = ({
	locale,
	startDate,
	endDate,
	onChange,
	labels,
}: {
	locale: string;
	startDate?: string;
	endDate?: string;
	onChange: (key: 'startDate' | 'endDate', value: string | undefined) => void;
	labels: { start: string; end: string; invalid: string };
}) => (
	<div
		className="flex items-center gap-1.5"
		data-testid="staff-audit-logs-date-range-filter"
	>
		<LocalizedDateInput
			locale={locale}
			ariaLabel={labels.start}
			errorMessage={labels.invalid}
			testId="staff-audit-logs-start-date"
			value={startDate}
			max={endDate ?? undefined}
			onChange={(value) => onChange('startDate', value)}
			className="h-9 w-37"
		/>
		<span aria-hidden="true" className="text-muted-foreground">
			–
		</span>
		<LocalizedDateInput
			locale={locale}
			ariaLabel={labels.end}
			errorMessage={labels.invalid}
			testId="staff-audit-logs-end-date"
			value={endDate}
			min={startDate ?? undefined}
			onChange={(value) => onChange('endDate', value)}
			className="h-9 w-37"
		/>
	</div>
);

const StaffAuditLogsPage = () => {
	const navigate = Route.useNavigate();
	const search = parseAuditLogsListSearchParams(
		Route.useSearch() as AuditLogsListSearchParamInput,
	);
	const { t, i18n } = useTranslation(['staff-audit-logs', 'common']);
	// The panel labels, category names and period presets live in `common`; the
	// page's array-bound `t` resolves in `staff-audit-logs` first, so those keys
	// would render raw. Bind them to the common namespace explicitly.
	const { t: tCommon } = useTranslation('common');
	const locale = i18n.language;
	const [isExportOpen, setIsExportOpen] = useState(false);
	const [shouldLogout, setShouldLogout] = useState(false);

	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeAuditLogsListSearchParams,
	);

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: buildAuditLogsCursorResetKey(search),
	});

	const catalogQuery = useAuditLogActionsQuery();
	const catalog = useMemo(
		() => buildAuditActionCatalog(catalogQuery.data?.actions ?? []),
		[catalogQuery.data],
	);

	const categories = parseAuditLogCategories(search.category);
	const selection = resolveAuditLogSelection({
		catalog,
		categories,
		sensitivity: search.sensitivity === 'sensitive',
		startDate: search.period
			? auditLogPeriodStart(search.period)
			: search.startDate,
		endDate: search.period ? undefined : search.endDate,
	});

	const queries = auditLogsQueries({ search, catalog });
	const query = useStaffAuditLogsQuery(
		{
			...queries.logs.variables,
			// The cursor lives in React state, never in URL search (decision 4):
			// the loader warms the first page, the page adds its own cursor.
			cursor: controller.apiVariables.cursor,
		},
		{ enabled: !selection.impossible },
	);
	const rows = toStaffAuditLogRows(query.data?.data);
	// An impossible filter combination must never fall back to a cached
	// unfiltered page: its query key is the unfiltered one, so reusing its
	// data would silently render events the filter excludes.
	const events: HistoryEvent[] = selection.impossible
		? []
		: toHistoryEvents(rows);
	const team = useStaffTeamOverview();

	const collectionComplete =
		query.data !== undefined &&
		query.data.nextCursor == null &&
		!controller.cursor.hasPreviousPage;
	const counts = query.data?.counts;
	// The counters are the API's whole-history facets, never the loaded page.
	const filters = buildAuditLogFilters({
		t: tCommon,
		catalog,
		search,
		// `null` while the API has not answered: only then is a category count
		// unknown. Once the facets are in, an absent category is a real 0.
		categoryCounts: counts ? countAuditCategories(counts) : null,
	});
	const actorGroup = buildActorPanelGroup(
		counts,
		tCommon,
		search,
		onSearchChange,
	);

	const filtersValue: ListFiltersValue = {
		category: categories,
		period: activePeriod(search),
		sensitivity: search.sensitivity === 'sensitive' ? ['sensitive'] : [],
	};

	const applyFilters = (next: ListFiltersValue): void => {
		const nextPeriod = (next.period ?? []).at(-1);
		void navigate({
			search: serializeAuditLogsListSearchParams({
				...search,
				category: serializeAuditLogCategories(
					(next.category ?? []) as HistoryCategory[],
				),
				period: toAuditLogPeriodPreset(nextPeriod),
				sensitivity: (next.sensitivity ?? []).includes('sensitive')
					? 'sensitive'
					: undefined,
				...customAuditLogDateRange(search, nextPeriod === 'custom'),
				cursor: undefined,
			}),
			replace: true,
		});
	};

	/** A typed custom range replaces the period preset: the two are the same
	 * filter, and `resolveAuditLogSelection` prefers `period` when both exist. */
	const setDateFilter = (
		key: 'startDate' | 'endDate',
		value: string | undefined,
	): void => {
		void navigate({
			search: serializeAuditLogsListSearchParams({
				...search,
				period: undefined,
				[key]: value,
				cursor: undefined,
			}),
			replace: true,
		});
	};

	const onSessionExpired = useCallback(() => setShouldLogout(true), []);
	const navigateToTeam = useCallback(
		(to: StaffTeamPath) => {
			void navigate({ to });
		},
		[navigate],
	);

	const queryError = query.error;
	if (queryError !== null && shouldLogoutForFailure(queryError)) {
		return <LogoutRedirect />;
	}

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	const totalCount = collectionComplete ? events.length : null;
	// The filter pair can exclude each other (a category with no sensitive
	// action): the page then renders the no-match state and never queries the
	// whole history behind an impossible filter.
	// While the action catalog has not fetched yet, an empty category
	// selection does not prove the pair impossible: keep the skeleton instead
	// of flashing the no-match state.
	const impossible = selection.impossible && catalogQuery.isFetched;
	// The history body has always painted the generic error cause — this page
	// never forwarded the query's error — so keep that exact surface.
	const historyQuery: QueryDisplayQuery<unknown> = {
		...query,
		error: null,
	};
	// A disabled query stays pending forever: an impossible filter paints the
	// no-match state, never a skeleton.
	if (impossible) {
		historyQuery.isPending = false;
		historyQuery.isError = false;
	}

	return (
		<>
			<HistoryPage
				testId={TEST_ID}
				title={t('audit-logs-page-title')}
				totalCount={totalCount}
				searchPlaceholder={tCommon('history-search-placeholder')}
				q={search.q ?? ''}
				onSearch={(next) =>
					onSearchChange({
						...search,
						...selectAuditSearchFilter(next),
						cursor: undefined,
					})
				}
				searchTestId="staff-audit-logs-search"
				cards={<AuditLogStatCards counts={counts} />}
				onExport={() => setIsExportOpen(true)}
				exportTestId="staff-audit-logs-export-trigger"
				banner={
					<QueryDisplay
						query={catalogQuery}
						variant="discreet"
						ErrorSlot={
							<div
								role="alert"
								className="flex items-center justify-between gap-2 rounded-[var(--publy-radius-medium-control)] border border-(--publy-alert-danger-border) bg-(--publy-alert-danger-bg) px-3 py-2.5"
							>
								<p className="text-sm text-(--publy-alert-danger-text)">
									{t('actions-filter-error')}
								</p>
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => void catalogQuery.refetch()}
								>
									{t('common:retry')}
								</Button>
							</div>
						}
					/>
				}
				events={events}
				locale={locale}
				onOpen={(event) => {
					void navigate({
						to: '/staff/audit-logs/$logId',
						params: { logId: event.id },
					});
				}}
				openLabel={(event) =>
					t('common:list-open-row', {
						name: event.action ?? event.actorName ?? event.id,
					})
				}
				emptyTitle={t('no-audit-logs-yet')}
				emptyText={t('no-audit-logs-description')}
				noMatchTitle={t('no-audit-logs-match-title')}
				noMatchText={t('no-audit-logs-match-description')}
				filters={filters}
				filtersValue={filtersValue}
				onFiltersChange={applyFilters}
				toolbarExtra={
					<DateRangeFilter
						locale={locale}
						startDate={search.startDate}
						endDate={search.endDate}
						onChange={setDateFilter}
						labels={{
							start: tCommon('start-date'),
							end: tCommon('end-date'),
							invalid: tCommon('invalid-date'),
						}}
					/>
				}
				panelGroups={buildStaffTeamPanelGroups(
					tCommon,
					'audit',
					team.counts,
					navigateToTeam,
				)}
				panelGroupsAfter={actorGroup}
				query={historyQuery}
				pager={
					rows.length > 0 ? (
						<DataTableCursorFooter
							testId={TEST_ID}
							pageIndex={controller.cursor.pageIndex}
							size={controller.size}
							onSizeChange={controller.onSizeChange}
							pageRowCount={rows.length}
							hasPreviousPage={controller.cursor.hasPreviousPage}
							hasNextPage={query.data?.nextCursor != null}
							isPaginationPending={query.isFetching}
							onNextPage={() =>
								controller.cursor.onNextPage(
									query.data?.nextCursor ?? undefined,
								)
							}
							onPreviousPage={controller.cursor.onPreviousPage}
							variant="flat"
						/>
					) : null
				}
			/>
			<AuditLogExportDrawer
				isOpen={isExportOpen}
				onOpenChange={setIsExportOpen}
				onAuthFailure={onSessionExpired}
				filters={{
					q: search.q,
					unknownActor: search.unknownActor,
					actions: selection.actions?.split(','),
					startDate: selection.startDate,
					endDate: selection.endDate,
				}}
			/>
		</>
	);
};

/** The period preset a filter value maps to; `custom` keeps its own dates. */
const toAuditLogPeriodPreset = (
	value: string | undefined,
): 'today' | 'week' | 'month' | undefined =>
	value === 'today' || value === 'week' || value === 'month'
		? value
		: undefined;

/** A custom typed range replaces the period preset (same filter, dates win). */
const customAuditLogDateRange = (
	search: AuditLogsListSearchParams,
	keepCustom: boolean,
): Pick<AuditLogsListSearchParams, 'startDate' | 'endDate'> =>
	keepCustom
		? { startDate: search.startDate, endDate: search.endDate }
		: { startDate: undefined, endDate: undefined };

export const Route = createFileRoute('/_authed-layout/staff/audit-logs')({
	staticData: {
		i18nNamespaces: ['staff-audit-logs'],
		pageOwnsSecondaryPanel: true,
		crumbs: () => [{ kind: 'label', labelKey: 'nav-staff-audit-logs' }],
	},
	validateSearch: (search) =>
		serializeAuditLogsListSearchParams(
			parseAuditLogsListSearchParams(search as AuditLogsListSearchParamInput),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		// The category filter resolves to action names through the action
		// registry; the page reads it from its own query, the loader from the
		// cache. `validateSearch` stores the wire shape (CSV filters); the page
		// re-parses it, so the loader does too.
		const search = parseAuditLogsListSearchParams(
			deps as AuditLogsListSearchParamInput,
		);
		const { queryClient } = context;
		const cached = queryClient.getQueryData<GetAuditLogActionsResponse>(
			staffAuditLogActionsQueryOptions.queryKey({}),
		);

		preloadRouteQueries(
			queryClient,
			auditLogsQueries({
				search,
				catalog: buildAuditActionCatalog(cached?.actions ?? []),
			}).spec,
		);

		if (cached !== undefined) {
			return;
		}

		// Cold registry: the filtered logs key is only known once it lands. Chain
		// the logs warm behind it, never awaited (the first call above already
		// started that fetch, so this one joins it); a failure is left to the
		// page's own query, like the helper does.
		void queryClient
			.query({
				queryKey: staffAuditLogActionsQueryOptions.queryKey({}),
				queryFn: () => staffAuditLogActionsQueryOptions.fetcher({}),
			})
			.then((loaded) => {
				preloadRouteQueries(
					queryClient,
					auditLogsQueries({
						search,
						catalog: buildAuditActionCatalog(
							(loaded as GetAuditLogActionsResponse).actions ?? [],
						),
					}).spec,
				);
			})
			.catch(() => {});
	},
	component: StaffAuditLogsPage,
});
