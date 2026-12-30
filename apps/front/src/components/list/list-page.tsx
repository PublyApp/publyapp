import { Collapse } from '@radandevist/radan-ui/collapse';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import type { SortingState } from '@tanstack/react-table';
import type { CSSProperties, ReactNode } from 'react';
import { createElement, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { SELECTION_LOCKED_TITLE_KEY } from '~/components/table/data-table';
import { DataTableStates } from '~/components/table/data-table-states';
import {
	CurrentRowsOnly,
	PreviousRowsProvider,
} from '~/components/table/previous-rows';
import { toListQuery } from '~/components/table/to-list-query';
import type { PageAction } from '~/components/ui/product-page';
import { StateSurface } from '~/components/ui/state-surface';
import { resolveQueryError } from '~/lib/server/query-error-resolver';

import { ColumnsPicker } from './columns-picker';
import { type FilterCounts, FilterChips, FilterMenu } from './filter-menu';
import { ListFilterPanel, type ListPanelGroup } from './filter-panel';
import { HomeTabs } from './home-tabs';
import { CardFoot, ListCard, ListCards } from './list-card';
import type { AddressFilters, NarrowingCause } from './list-narrowing';
import { ListPageHeader } from './list-page-header';
import { useListPage } from './list-page-state';
import { ListTable } from './list-table';
import { ListToolbar } from './list-toolbar';
import { ListTopMark } from './list-top-mark';
import {
	type ListColumn,
	type ListFiltersValue,
	type ListFilter,
	type ListMobileCard,
	type ListSelection,
	type ListTab,
	openerFor,
} from './list-types';
import { NoResultState } from './no-result-state';
import { SearchField } from './search-field';
import { SortMenu } from './sort-menu';

const PANEL_TARGET_ID = 'app-shell-page-panel';

export type ListPageProps<T extends { id: string }> = {
	testId?: string;
	ariaLabel: string;
	title: string;
	/** Omit when the API has no search parameter: the toolbar then has no
	 * text field rather than one that silently filters nothing. */
	searchPlaceholder?: string;
	/** Page-owned navigation groups, before the filter-shortcut groups. */
	panelGroups?: ListPanelGroup[];
	/** Explicit side-panel group order (keys), so a page's group can sit
	 * between two filter groups as the prototype's does. Unlisted groups keep
	 * their default order after the listed ones. */
	panelOrder?: readonly string[];
	/** The row's accessible name for its selection checkbox. */
	rowLabel?: (row: T) => string;
	/** An exact total for the inset count badge, when the API provides one. */
	count?: number | null;
	/** After the API search, before the page's tabs and filters. */
	rows: T[];
	columns: ListColumn<T>[];
	defaultColumns: string[];
	lockedColumn: string;
	sorting: SortingState;
	onSortingChange: (next: SortingState) => void;
	q: string;
	onSearch: (q: string | undefined) => void;
	/** Locale for the client-side sort collation (the runtime i18n locale). */
	locale?: string;
	filters: ListFilter<T>[];
	filtersValue: ListFiltersValue;
	onFiltersChange: (next: ListFiltersValue) => void;
	/** Filters the address holds that the menu does not declare (a drill-down link). */
	addressFilters?: AddressFilters;
	/** API facet counts for the filter menu and panel shortcuts. Keys are
	 * filter ids and choice values; a missing/null entry renders « — ». */
	counts?: FilterCounts;
	/** API counts for the side panel only (whole collection, ignoring the other
	 * filters); falls back to `counts` when the API has no separate source. */
	panelCounts?: FilterCounts;
	/**
	 * Whether the counters (panel groups, filter-menu badges, tabs) describe the
	 * whole collection. Pass `false` when the counter source is not fully loaded
	 * (cursor pagination with no count endpoint): the counters then show « — »
	 * instead of summing a partial page. The totals have their own flag
	 * (`totalsKnown`).
	 */
	countsKnown?: boolean;
	/**
	 * The whole collection the counters count, when `rows` is a page the API has
	 * already narrowed (a server-side filter or search). Defaults to `rows`.
	 * The side panel keeps these whole-collection counters under a filter, as
	 * the prototype does; the filter menu still facets them per choice.
	 */
	countRows?: T[];
	/**
	 * Whether `rows` is the complete filtered collection, so the pinned totals
	 * may sum it. Defaults to `countsKnown`. A filter does not make the totals
	 * unknown: a complete filtered page has exact filtered totals.
	 */
	totalsKnown?: boolean;
	/** The « nothing yet » text (the generic page has no resource noun). */
	emptyText: string;
	tabs?: ListTab<T>[];
	currentTab?: string;
	onTabChange?: (key: string) => void;
	/** The figures above the list; a toggle folds them. */
	cards?: ReactNode;
	totals: (rows: T[]) => Map<string, string>;
	onOpen: (row: T) => void;
	/** Rows it rejects show no open affordance (table button, Enter, card link). */
	canOpen?: (row: T) => boolean;
	openLabel: (row: T) => string;
	mobileCard: (row: T) => ListMobileCard;
	selection?: ListSelection;
	renderActions?: (row: T) => ReactNode;
	onExport?: () => void;
	/** The primary action as data: the desktop button and the mobile
	 * speed-dial action. */
	newAction?: PageAction;
	inset?: { description?: string };
	/** The list query. Its loading/error state is rendered through
	 * `QueryDisplay`; the rows themselves stay the `rows` prop (a caller may
	 * narrow or merge them before rendering). */
	query: QueryDisplayQuery<unknown>;
	/** Extra content in the error state (e.g. a 403 explanation); falls back to
	 * the resolved description when omitted. */
	errorContent?: ReactNode;
	/** Extra content under the table (a cursor pager). */
	footer?: ReactNode;
	/** The page the pager shows (0 for the first): a change brings the list back to its top. */
	pageIndex: number;
	/** Extra content after the page (a drawer). */
	after?: ReactNode;
	/** Rendered between the chips and the table (a floating selection bar). */
	bulkBar?: ReactNode;
	/** Extra pinned-toolbar controls (e.g. a locale-formatted date range). */
	toolbarExtra?: ReactNode;
};

// createElement, not <Icon />: the drawer-description guard cannot attribute a JSX tag bound to a parameter.
const FilterGlyph = ({ icon }: { icon: TablerIcon }) =>
	createElement(icon, { 'aria-hidden': true, className: 'size-4 shrink-0' });

type PanelPage = {
	panelCounts: FilterCounts;
	shortcut: (key: string, value: string) => void;
};

/** One side-panel group per filter flagged `panel`, with its counters. */
const toFilterPanelGroups = <T,>(
	filters: ListFilter<T>[],
	filtersValue: ListFiltersValue,
	page: PanelPage,
): ListPanelGroup[] =>
	filters.flatMap((filter) =>
		filter.panel
			? [
					{
						key: filter.key,
						title: filter.label,
						entries: filter.choices.map((choice) => ({
							key: `${filter.key}:${choice.value}`,
							label: choice.label,
							icon: choice.icon ?? <FilterGlyph icon={filter.icon} />,
							count: page.panelCounts[filter.key]?.[choice.value] ?? null,
							active: filtersValue[filter.key]?.includes(choice.value) ?? false,
							onClick: () => page.shortcut(filter.key, choice.value),
						})),
					},
				]
			: [],
	);

/** The groups in the page's declared order; unlisted groups go last. */
const orderPanelGroups = (
	groups: ListPanelGroup[],
	order?: readonly string[],
): ListPanelGroup[] => {
	if (!order) {
		return groups;
	}
	const rank = new Map(order.map((key, index) => [key, index] as const));
	return [...groups].sort(
		(a, b) =>
			(rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) -
			(rank.get(b.key) ?? Number.MAX_SAFE_INTEGER),
	);
};

/** The title's count badge: the API's, else the whole collection's when known. */
const headerCount = <T extends { id: string }>({
	count,
	countsKnown = true,
	countRows,
	rows,
}: ListPageProps<T>): number | null => {
	if (count !== undefined && count !== null) {
		return count;
	}
	return countsKnown ? (countRows ?? rows).length : null;
};

// 40 px above and below the message instead of 48: an empty list fits a
// 1366x768 laptop's page without a scroll of its own.
const EMPTY_AIR = 'py-10';

/** The flat state under the list: « nothing yet », or « no result » with what
 * narrows the list named and a Clear button. */
const ListEmptyState = ({
	cause,
	onClear,
	description,
	testId,
	searchTestId,
}: {
	cause: NarrowingCause | null;
	onClear: () => void;
	description: ReactNode;
	testId?: string;
	searchTestId?: string;
}) => {
	const { t } = useTranslation('common');
	if (cause) {
		return (
			<NoResultState
				cause={cause}
				onClear={onClear}
				testId={testId}
				searchTestId={searchTestId}
				className={EMPTY_AIR}
			/>
		);
	}
	return (
		<StateSurface
			title={t('list-empty-title')}
			description={description}
			testId={testId}
			className={EMPTY_AIR}
		/>
	);
};

const emptyTestId = (testId: string | undefined, noResult: boolean) =>
	testId ? `${testId}-${noResult ? 'no-match' : 'empty'}` : undefined;

const toSearchTestId = (testId: string | undefined) =>
	testId ? `${testId}-search` : undefined;

/** The stat cards under the title, folded by the title row's toggle. */
const StatsCards = ({ cards, open }: { cards: ReactNode; open: boolean }) =>
	cards ? (
		<Collapse open={open} axis="y" className="[--collapse-gap:0px]">
			<div className="grid grid-cols-[repeat(auto-fit,minmax(min(230px,50%-8px),1fr))] gap-4">
				{cards}
			</div>
		</Collapse>
	) : null;

/**
 * The one generic list page (Shopkart OS `sk-orgs/list-page.tsx` +
 * `ListConfig<T>`): title row, collapsible StatCards, optional tabs with
 * counts, the pinned toolbar (search, sort, filters, columns), filter chips,
 * the data table with pinned header/totals and meta cards below `md`, and the
 * side panel's filter-shortcut groups with counters. Every admin list —
 * including the ones inside a detail tab through `inset` — renders this.
 *
 * Its derived state lives in `useListPage` and its title row in
 * `ListPageHeader`, so this component stays under the
 * `react-doctor/no-giant-component` size bound.
 */
export const ListPage = <T extends { id: string }>(props: ListPageProps<T>) => {
	const { t } = useTranslation('common');
	const page = useListPage(props);
	const list = toListQuery(props.query, page.displayed.length);
	const opener = openerFor(props.onOpen, props.canOpen);
	const { filters, filtersValue } = props;
	// #2291: one error state. The shared resolver owns the 5xx/4xx copy and
	// whether a Retry action belongs on the surface (403 and 404 do not).
	const queryError = props.query.error ?? undefined;
	const resolvedError =
		queryError === undefined ? undefined : resolveQueryError(queryError, t);
	// A forbidden body has no create/export chrome: acting on a page the user
	// cannot read is a lie (the 403 screenshot showed both on /staff/roles).
	// The shared list header owns that rule for every ListPage.
	const forbidden = resolvedError?.kind === 'forbidden';

	const panelGroups = orderPanelGroups(
		[
			...(props.panelGroups ?? []),
			...toFilterPanelGroups(filters, filtersValue, page),
		],
		props.panelOrder,
	);

	// The table keeps its shell and shows the same flat state family the old
	// DataTable rendered (owner decision R3-4b): a search miss gets the
	// primary glyph, an empty collection (or a filter miss, which keeps the
	// consumer's wording) the neutral one. Only the desktop copy carries the
	// test id — the mobile card list renders the same node, and a duplicated
	// id would make every locator ambiguous.
	const cause = page.bodyState === 'no-match' ? page.noResultCause : null;
	const [clears, setClears] = useState(0);
	const clearNarrowing = () => {
		setClears((value) => value + 1);
		props.onSearch(undefined);
		page.clearAllFilters();
		props.addressFilters?.onClear();
	};
	const emptyState = (testId?: string) => (
		<ListEmptyState
			cause={cause}
			onClear={clearNarrowing}
			description={page.emptyContent}
			testId={testId}
			searchTestId={toSearchTestId(props.testId)}
		/>
	);
	const emptyNode = emptyState();
	const tableEmptyNode = emptyState(emptyTestId(props.testId, cause !== null));

	// The body's loading and error states, and the table itself: `QueryDisplay`
	// picks one. The empty state lives inside the table shell (desktop and
	// mobile), so the empty slot and the data slot are the same node.
	const table = (
		<ListTable
			ariaLabel={props.ariaLabel}
			testId={props.testId}
			specs={page.specs}
			ids={page.ids}
			rows={page.tableRows}
			head={page.head}
			sorting={props.sorting}
			onSortingChange={props.onSortingChange}
			totals={page.totalCells}
			onOpen={props.onOpen}
			canOpen={props.canOpen}
			openLabel={props.openLabel}
			rowLabel={
				props.rowLabel ??
				((row: T) => (row as { name?: string }).name ?? row.id)
			}
			selection={props.selection}
			empty={tableEmptyNode}
			onMove={page.moveShown}
			cards={
				<ListCards
					count={page.displayed.length}
					empty={emptyNode}
					summary={undefined}
				>
					{page.displayed.map((row) => {
						const card = props.mobileCard(row);
						return (
							<ListCard
								key={row.id}
								onOpen={opener(row)}
								openLabel={props.openLabel(row)}
								code={card.code}
								badges={card.badges}
								end={card.end}
								title={card.title}
								sub={card.sub}
							>
								{card.foot ? (
									<CardFoot label={card.foot[0]} value={card.foot[1]} />
								) : null}
							</ListCard>
						);
					})}
				</ListCards>
			}
		/>
	);
	const tableState = (bodyState: 'loading' | 'error') => (
		<DataTableStates
			testId={props.testId ?? 'list'}
			bodyState={bodyState}
			resolvedRowHeight={48}
			onRetry={() => void props.query.refetch()}
			errorKind={resolvedError?.kind}
			error={queryError}
			errorTitle={resolvedError?.title}
			errorRetryable={resolvedError?.supportsRetry}
			errorContent={
				props.errorContent ??
				resolvedError?.description ??
				t('list-error-default-description')
			}
			emptyContent={page.emptyContent}
		/>
	);

	return (
		<div
			// The page scrolls, never the table (radan-ui's table-scroll rule): the
			// root only has a minimum height, so a short list still fills the page.
			className="flex min-h-full flex-1 flex-col gap-6"
			data-testid={props.testId}
			data-list-page=""
			style={{ '--search-height': `${page.searchHeight}px` } as CSSProperties}
		>
			<ListPageHeader
				title={props.title}
				inset={props.inset}
				count={headerCount(props)}
				onExport={forbidden ? undefined : props.onExport}
				isExportWaiting={list.isPrevious}
				newAction={forbidden ? undefined : props.newAction}
				cards={props.cards}
				statsOpen={page.statsOpen}
				onToggleStats={page.toggleStats}
			/>
			<StatsCards cards={props.cards} open={page.statsOpen} />
			<ListTopMark pageIndex={props.pageIndex} isPrevious={list.isPrevious} />
			{(props.tabs?.length ?? 0) > 1 ? (
				<HomeTabs
					tabs={page.tabDefs}
					current={page.tab}
					label={props.title}
					onPick={page.pickTab}
				/>
			) : null}
			<ListToolbar
				testId={props.testId}
				top={page.top}
				onHeightChange={page.setSearchHeight}
				tabs={(props.tabs?.length ?? 0) > 1}
				search={
					props.searchPlaceholder ? (
						<SearchField
							key={page.selecting ? 'selection' : 'browse'}
							resetKey={clears}
							q={props.q}
							onSearch={props.onSearch}
							placeholder={props.searchPlaceholder}
							testId={toSearchTestId(props.testId)}
							disabled={page.selecting}
						/>
					) : null
				}
			>
				{props.toolbarExtra}
				<SortMenu
					sort={
						page.sort && page.specs.has(page.sort.id) ? page.sort : undefined
					}
					onSort={props.onSortingChange}
					disabled={page.selecting}
					disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
					columns={page.specs}
					ids={page.shown}
					defaultLabel={t('list-sort-default')}
				/>
				{filters.length > 0 ? (
					<FilterMenu
						filters={filters}
						active={filtersValue}
						counts={page.counts}
						onToggle={page.toggleFilter}
						onClear={page.clearFilter}
					/>
				) : null}
				<ColumnsPicker
					shown={page.shown}
					onChange={page.setShown}
					onReset={page.resetColumns}
					columns={
						new Map(
							props.columns.map((column) => [
								column.id,
								{
									label: column.header,
									icon: column.icon,
									width: column.width,
								},
							]),
						)
					}
					locked={props.lockedColumn}
					isDefault={page.isDefaultColumns}
				/>
			</ListToolbar>
			<FilterChips
				filters={filters}
				active={filtersValue}
				onToggle={page.toggleFilter}
				onClearAll={page.clearAllFilters}
			/>
			<PreviousRowsProvider value={list.isPrevious}>
				<CurrentRowsOnly>{props.bulkBar}</CurrentRowsOnly>
				<QueryDisplay
					query={list.query}
					LoadingSlot={tableState('loading')}
					ErrorSlot={tableState('error')}
					EmptySlot={table}
				>
					{table}
				</QueryDisplay>
				<div
					data-list-pager=""
					className="max-md:empty:hidden md:-mt-6 md:sticky md:bottom-0 md:z-(--publy-z-raised) md:bg-background md:pb-4 print:static"
				>
					{props.footer}
				</div>
			</PreviousRowsProvider>
			<ListFilterPanel groups={panelGroups} targetId={PANEL_TARGET_ID} />
			{props.after}
		</div>
	);
};
