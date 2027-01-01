import {
	IconChevronLeft,
	IconChevronRight,
	type TablerIcon,
} from '@tabler/icons-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
	type Narrowing,
	narrowingCause,
} from '~/components/list/list-narrowing';
import { usePublishedHeight } from '~/components/list/use-published-height';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { SearchInput } from '~/components/ui/search-input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '~/components/ui/select';
import { resolveQueryError } from '~/lib/server/query-error-resolver';
import { PAGE_SIZE_OPTIONS } from '~/lib/url-state/table-search-params';
import { cn } from '~/lib/utils';

import { columnDisplayMeta } from './column-display-meta';
import {
	getCoreRowModel,
	useLegacyTable as useReactTable,
} from './column-type';
import type { ColumnDef } from './column-type';
import { DataTableGrid } from './data-table-grid';
import {
	hasPhoneSort,
	phoneCardsMarker,
	phoneFooterVariant,
	usePhoneCard,
	type DataTablePhoneCard,
} from './data-table-phone-card';
import {
	DataTableCardsOrGrid,
	DataTablePhoneTopMark,
} from './data-table-phone-cards';
import { DataTablePhoneToolbarEnd } from './data-table-phone-sort';
import { DataTableStates } from './data-table-states';
import { derivePaginationRange } from './pagination-range';
import { PreviousRowsProvider } from './previous-rows';
import { toSortingState } from './sort-descriptor';
import type { SortState } from './sort-descriptor';
import {
	DENSITY_TO_ROW_HEIGHT,
	TABLE_DEFAULT_ROW_HEIGHT,
} from './table-row-height';
import type { TableDensity, TableRowHeight } from './table-row-height';
import { toListQuery } from './to-list-query';
import {
	collectDisplayBreakpoints,
	useMatchedBreakpoints,
} from './use-matched-breakpoints';
import { usePreviousRows } from './use-previous-rows';
import { useRetreatFromEmptyPage } from './use-retreat-from-empty-page';
import type { UseRowSelectionResult } from './use-row-selection';

// v9 moved VisibilityState to table-core; this alias keeps the type local.
type VisibilityState = Record<string, boolean>;

export type { TableRowHeight };

/**
 * Shared i18n key for the "disabled while rows are selected" tooltip title —
 * export it so route-level tables don't hand-roll their own duplicate
 * literal (see tenants/$tenantId/roles.tsx's now-removed local copy).
 */
export const SELECTION_LOCKED_TITLE_KEY = 'selection-locked-while-selecting';

export type DataTableToolbarProps = {
	testId: string;
	/**
	 * Both omitted together hides the search input entirely — for a list
	 * whose backend has no search contract, rendering a text box that quietly
	 * does nothing is a lie about what the product can do (users-auth-r6-F2).
	 * Every list with a real search contract must keep passing both.
	 */
	searchDraft?: string;
	onSearchDraftChange?: (value: string) => void;
	searchPlaceholder?: string;
	disabled?: boolean;
	disabledTitle?: string;
	toolbarEnd?: ReactNode;
	/** Added to the toolbar's own classes: a screen that pins it passes `PINNED_TOOLBAR_CLASS`. */
	className?: string;
	/** The toolbar's measured height, for the header that pins under it. */
	onHeightChange?: (height: number) => void;
};

/** Search input + toolbarEnd slot. Extracted so non-table list surfaces (e.g.
 * a card grid) can share the exact toolbar DataTable renders. */
export const DataTableToolbar = ({
	testId,
	searchDraft,
	onSearchDraftChange,
	searchPlaceholder,
	disabled = false,
	disabledTitle,
	toolbarEnd,
	className,
	onHeightChange,
}: DataTableToolbarProps) => {
	const { t } = useTranslation('common');
	const ref = useRef<HTMLDivElement>(null);
	usePublishedHeight(ref, onHeightChange);
	const resolvedPlaceholder = searchPlaceholder ?? t('search');

	return (
		<div
			ref={ref}
			className={cn('publy-data-table-toolbar', className)}
			data-testid={`${testId}-toolbar`}
		>
			{onSearchDraftChange ? (
				<SearchInput
					aria-label={t('search')}
					size="table"
					value={searchDraft ?? ''}
					onValueChange={onSearchDraftChange}
					disabled={disabled}
					title={disabled ? disabledTitle : undefined}
					placeholder={resolvedPlaceholder}
					clearLabel={t('clear-search')}
					data-testid={`${testId}-search`}
				/>
			) : null}
			{toolbarEnd ? (
				<div className="publy-data-table-toolbar-end">{toolbarEnd}</div>
			) : null}
		</div>
	);
};

export type DataTableCursorFooterProps = {
	testId: string;
	pageIndex: number;
	size: number;
	onSizeChange: (nextSize: number) => void;
	/** Rows rendered on the current page — the range counter's end bound.
	 * Distinct from `size`: the last page is usually partial (#282).
	 * REQUIRED on purpose (#1562): when it was optional it silently fell back
	 * to `size`, so a caller that forgot it showed "1–20" on a page holding 7
	 * rows. An omission is a wrong number on screen, not a missing feature —
	 * the type is what makes forgetting impossible. */
	pageRowCount: number;
	/** Total item count for the current query, when the backend exposes one.
	 * A missing value means UNKNOWN (cursor surfaces, count still in flight)
	 * and renders the bare range — never zero (#999's distinction). */
	totalCount?: number | null;
	hasPreviousPage: boolean;
	hasNextPage: boolean;
	isPaginationPending: boolean;
	onNextPage: () => void;
	onPreviousPage: () => void;
	disabled?: boolean;
	disabledTitle?: string;
	/** Renders without the enclosing card's background/border-top, for list
	 * surfaces (e.g. a card grid) whose footer sits directly on the page. */
	variant?: 'card' | 'flat';
	/** Added to the footer's own classes: a screen that pins it passes `PINNED_PAGER_CLASS`. */
	className?: string;
};

/** "Rows per page" + Previous/Next cursor pager. Extracted so non-table list
 * surfaces can share the exact footer DataTable renders. */
export const DataTableCursorFooter = ({
	testId,
	pageIndex,
	size,
	onSizeChange,
	pageRowCount,
	totalCount,
	hasPreviousPage,
	hasNextPage,
	isPaginationPending,
	onNextPage,
	onPreviousPage,
	disabled = false,
	disabledTitle,
	variant = 'card',
	className,
}: DataTableCursorFooterProps) => {
	const { t } = useTranslation('common');
	const isPrevious = usePreviousRows();
	const isBusy = isPaginationPending || isPrevious;
	const paginationDisabled = disabled || isBusy;

	// #999's rule propagated to the label: a total of zero is only ever shown
	// when zero is REAL; an absent total means unknown and shows the bare
	// range. `pageRowCount` is required (#1562), so there is no fallback to
	// `size` left to hide a partial last page behind a full-page count.
	const range = derivePaginationRange({
		pageIndex,
		size,
		pageRowCount,
		totalCount,
	});
	let rangeLabelNode: string;
	if (range.kind === 'zero') {
		rangeLabelNode = t('range-no-total', { count: 0 });
	} else if (range.kind === 'known-total') {
		rangeLabelNode = t('range-of-total', {
			count: range.total,
			start: range.start,
			end: range.end,
		});
	} else {
		// Total unknown (cursor surface or count in flight): the counted
		// range alone. Never a fabricated "of 0".
		rangeLabelNode = t('range-of-counted', {
			count: range.end - range.start + 1,
			start: range.start,
			end: range.end,
		});
	}

	return (
		<div
			className={cn(
				'publy-data-table-footer',
				variant === 'flat' && 'publy-data-table-footer--flat',
				className,
			)}
			data-testid={`${testId}-footer`}
		>
			<div className="flex items-center gap-2">
				{/* Announced as one sentence when the asked page is on screen.
				    Emptying it while the previous rows stay is silent. */}
				<span
					aria-live="polite"
					aria-atomic="true"
					className="flex items-center gap-2 empty:-mr-2"
				>
					{isPrevious ? null : (
						<>
							<span data-slot="page-label" data-testid={`${testId}-page-label`}>
								{t('page-n', { page: pageIndex + 1 })}
							</span>
							<span
								data-slot="range-label"
								data-testid={`${testId}-range-label`}
							>
								{rangeLabelNode}
							</span>
						</>
					)}
				</span>
				{isPrevious ? (
					<span data-slot="page-label">
						{t('loading-page-n', { page: pageIndex + 1 })}
					</span>
				) : null}
				{isBusy ? (
					<span
						aria-hidden="true"
						className="size-3.5 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground"
					/>
				) : null}
			</div>

			<div className="flex items-center gap-4">
				<div className="flex items-center gap-2">
					<span data-slot="rows-per-page-label">{t('rows-per-page')}</span>
					<span
						className="publy-page-size-select"
						data-testid={`${testId}-page-size`}
					>
						<Select
							value={String(size)}
							onValueChange={(nextValue) => {
								if (typeof nextValue === 'string') {
									onSizeChange(Number(nextValue));
								}
							}}
							disabled={paginationDisabled}
						>
							<SelectTrigger
								aria-label={t('rows-per-page')}
								className="h-7 gap-1 rounded-[10px] bg-background px-2 text-xs shadow-none"
								data-testid={`${testId}-page-size-trigger`}
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{PAGE_SIZE_OPTIONS.map((option) => (
									<SelectItem key={String(option)} value={String(option)}>
										{option}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</span>
				</div>

				<div className="flex items-center gap-1">
					<span title={disabled ? disabledTitle : undefined}>
						<button
							className="publy-pager-button"
							type="button"
							aria-label={t('previous-page')}
							disabled={paginationDisabled || !hasPreviousPage}
							onClick={onPreviousPage}
							data-testid={`${testId}-prev-page`}
						>
							<IconChevronLeft className="size-4" />
						</button>
					</span>
					<span className="publy-pager-current">{pageIndex + 1}</span>
					<span title={disabled ? disabledTitle : undefined}>
						<button
							className="publy-pager-button"
							type="button"
							aria-label={t('next-page')}
							disabled={paginationDisabled || !hasNextPage}
							onClick={onNextPage}
							data-testid={`${testId}-next-page`}
						>
							<IconChevronRight className="size-4" />
						</button>
					</span>
				</div>
			</div>
		</div>
	);
};

export type DataTableProps<TData extends { id: string }> = {
	testId: string;
	ariaLabel: string;
	columns: ColumnDef<TData>[];
	rows: TData[];
	/** The table's query. `QueryDisplay` owns the pending / error / empty
	 * branch (the table keeps its own skeleton, error and no-match bodies as
	 * its slots); the rows themselves stay the `rows` prop, because a caller
	 * may narrow or merge them before rendering. A failed refetch that still
	 * holds rows keeps them on screen — the same `discreet` rule as the rest
	 * of the migration (#2341). */
	query: QueryDisplayQuery;
	/** The committed search and the active filters: zero rows then render
	 * "no results" naming the cause, with a Clear button, instead of "nothing
	 * here". Required: a list that forgets it cannot tell the two apart. */
	narrowing: Narrowing;
	/** Cursor-pager state and callbacks, rendered inside the table card.
	 * Grouped so the component stays under the `no-many-boolean-props` cap
	 * without a suppression (#1291 rung 1). */
	pagination: DataTablePaginationState;
	errorContent?: ReactNode;
	emptyContent?: ReactNode;
	/** Icon overriding the default `IconAlertCircle` for the error state. */
	errorIcon?: TablerIcon;
	/** Title overriding the default "list unavailable" copy for the error state. */
	errorTitle?: string;
	/** Icon overriding the default `IconInbox` for the empty state. */
	emptyIcon?: TablerIcon;
	/** Title overriding the default "nothing here" copy for the empty state. */
	emptyTitle?: string;
	/** Extra actions rendered alongside the empty state (e.g. an invite CTA). */
	emptyActions?: ReactNode;
	sort: SortState;
	onSortChange: (nextSort: SortState | undefined) => void;
	size: number;
	onSizeChange: (nextSize: number) => void;
	searchDraft?: string;
	onSearchDraftChange?: (value: string) => void;
	density?: TableDensity;
	rowHeight?: TableRowHeight;
	selection?: UseRowSelectionResult;
	/** Right-aligned toolbar controls (filters, view toggles). */
	toolbarEnd?: ReactNode;
	searchPlaceholder?: string;
	/** Row selection checkbox aria-label source — defaults to `row.id` (a raw
	 * UUID, announced as-is). Pass the row's display name/email/etc. so a
	 * screen-reader user hears "Select Acme Corporation", not "Select
	 * 0195f6a7-3c2e-…". */
	getRowLabel?: (row: TData) => string;
	/** Below `md` each row is this card instead of a table row; a selection and the
	 * row menu go on the card. */
	phoneCard?: (row: TData) => DataTablePhoneCard;
};

type DataTablePaginationState = {
	pageIndex: number;
	hasPreviousPage: boolean;
	hasNextPage: boolean;
	/** A follow-up page is in flight; pager controls show busy state. */
	isPaginationPending: boolean;
	onNextPage: () => void;
	onPreviousPage: () => void;
	// NOTE (#1562): there is deliberately no `pageRowCount` here. `DataTable`
	// renders its own rows, so it knows the page's real row count and passes
	// `rows.length` to the footer itself. An optional field here would be read
	// by nobody: a caller setting it would be silently ignored, which is the
	// same silence — a wrong range label with no error — that this change
	// exists to remove. The prop stays REQUIRED on `DataTableCursorFooter`,
	// whose caller does not own the rows.
	/** Total item count when the backend exposes one; a missing value means
	 * UNKNOWN and renders the bare range — never zero (#282, #999). */
	totalCount?: number | null;
};

const rowIdLabel = (row: { id: string }): string => row.id;

// The pager state stays a grouped object so the public prop list stays clear
// of scattered booleans (`no-many-boolean-props`) (#1291 rung 1).
export const DataTable = <TData extends { id: string }>({
	testId,
	ariaLabel,
	columns,
	rows,
	query,
	narrowing,
	pagination: {
		pageIndex,
		hasPreviousPage,
		hasNextPage,
		isPaginationPending,
		onNextPage,
		onPreviousPage,
		totalCount,
	},
	errorContent,
	emptyContent,
	errorIcon,
	errorTitle,
	emptyIcon,
	emptyTitle,
	emptyActions,
	sort,
	onSortChange,
	size,
	onSizeChange,
	searchDraft,
	onSearchDraftChange,
	selection,
	toolbarEnd,
	searchPlaceholder,
	rowHeight,
	density,
	getRowLabel = rowIdLabel,
	phoneCard: phoneCardBuilder,
}: DataTableProps<TData>) => {
	// "use no memo" — the table instance from `useReactTable` is MUTABLE and
	// identity-stable across renders; its row model updates in place when the
	// `data` option changes. The React Compiler (on in production builds,
	// vite.config.ts) caches this component's JSX children, so after a search
	// clear or pagination move only DataTable itself re-rendered while its
	// extracted children kept showing the PREVIOUS page's rows. The CI e2e
	// failures on 2026-08-24 across five specs (search-clear restore, status-
	// filter reset, role-filter disabled state, pager Previous) were one
	// root cause. Opting these three components out restores pre-split
	// semantics: children re-render whenever the parent does. Keep any
	// component that reads `table.*` during render out of the compiler.
	'use no memo';
	const { t } = useTranslation('common');
	const phoneCard = usePhoneCard(phoneCardBuilder);
	// #2291: one error state. Same resolver as `ListPage` — 5xx keeps Retry,
	// 403/404 drop it. A null error (the query's idle value) keeps the
	// historical always-retry default for callers that cannot supply a cause.
	const error = query.error ?? undefined;
	const resolvedError =
		error === undefined ? undefined : resolveQueryError(error, t);
	const isSelectionMode = selection?.isSelectionMode ?? false;
	useRetreatFromEmptyPage({ pageIndex, onPreviousPage }, query, rows.length);
	const displayBreakpoints = useMemo(
		() => collectDisplayBreakpoints(columns),
		[columns],
	);
	const matchedBreakpoints = useMatchedBreakpoints(displayBreakpoints);
	const [focusedCell, setFocusedCell] = useState({ row: 0, cell: 0 });
	const columnVisibility = useMemo<VisibilityState>(() => {
		const visibility: VisibilityState = {};
		for (const column of columns) {
			const hideBelow = columnDisplayMeta(column).hideBelow;
			if (hideBelow != null && column.id != null) {
				visibility[column.id] = matchedBreakpoints.has(hideBelow);
			}
		}
		return visibility;
	}, [columns, matchedBreakpoints]);
	// What a table folds under the name reads this list: one decision.
	const hiddenColumns = Object.keys(columnVisibility)
		.filter((id) => !columnVisibility[id])
		.join(' ');
	const resolvedRowHeight = useMemo<TableRowHeight>(() => {
		if (rowHeight != null) {
			return rowHeight;
		}

		if (density != null) {
			return DENSITY_TO_ROW_HEIGHT[density];
		}

		return TABLE_DEFAULT_ROW_HEIGHT;
	}, [rowHeight, density]);

	const table = useReactTable({
		data: rows,
		columns,
		state: { sorting: toSortingState(sort), columnVisibility },
		manualSorting: true,
		getCoreRowModel: getCoreRowModel(),
		getRowId: (row) => row.id,
	});

	// `QueryDisplay` reads emptiness from `data`; the table renders the `rows`
	// prop, so hand it the row list. `undefined` on a zero-row page keeps the
	// empty branch, and `discreet` then keeps rows already on screen when a
	// background refetch fails.
	const list = toListQuery(query, rows.length);
	const stateQuery: QueryDisplayQuery = {
		...list.query,
		data: rows.length > 0 ? rows : undefined,
	};
	const cause = narrowingCause(narrowing);
	const noResult = cause
		? {
				cause,
				onClear: narrowing.onClear,
			}
		: undefined;
	const renderState = (
		bodyState: 'loading' | 'error' | 'empty' | 'no-match',
	) => (
		<DataTableStates
			testId={testId}
			bodyState={bodyState}
			resolvedRowHeight={resolvedRowHeight}
			onRetry={() => void query.refetch()}
			errorContent={errorContent ?? resolvedError?.description}
			emptyContent={emptyContent}
			errorIcon={errorIcon}
			errorTitle={errorTitle ?? resolvedError?.title}
			errorRetryable={resolvedError?.supportsRetry}
			errorKind={resolvedError?.kind}
			error={error}
			emptyIcon={emptyIcon}
			emptyTitle={emptyTitle}
			emptyActions={emptyActions}
			noResult={noResult}
		/>
	);

	return (
		<div className="publy-data-table-shell" data-testid={testId}>
			<DataTablePhoneTopMark
				active={phoneCardBuilder !== undefined}
				pageIndex={pageIndex}
				isPrevious={list.isPrevious}
			/>
			<DataTableToolbar
				testId={testId}
				searchDraft={searchDraft}
				onSearchDraftChange={onSearchDraftChange}
				searchPlaceholder={searchPlaceholder}
				disabled={isSelectionMode}
				disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
				toolbarEnd={
					hasPhoneSort(phoneCard, table) ? (
						<DataTablePhoneToolbarEnd
							table={table}
							sort={sort}
							onSortChange={onSortChange}
							disabled={isSelectionMode}
							disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
						>
							{toolbarEnd}
						</DataTablePhoneToolbarEnd>
					) : (
						toolbarEnd
					)
				}
			/>

			<QueryDisplay
				query={stateQuery}
				variant="discreet"
				LoadingSlot={renderState('loading')}
				ErrorSlot={renderState('error')}
				EmptySlot={renderState(noResult ? 'no-match' : 'empty')}
			>
				<PreviousRowsProvider value={list.isPrevious}>
					<div
						className="publy-table-card"
						data-row-height={resolvedRowHeight}
						data-slot="table-card"
						data-hidden-columns={hiddenColumns}
						data-testid={`${testId}-card`}
						{...phoneCardsMarker(phoneCard)}
					>
						<DataTableCardsOrGrid
							testId={testId}
							rows={rows}
							card={phoneCard}
							selection={selection}
							getRowLabel={getRowLabel}
							grid={
								<DataTableGrid
									testId={testId}
									ariaLabel={ariaLabel}
									table={table}
									matchedBreakpoints={matchedBreakpoints}
									resolvedRowHeight={resolvedRowHeight}
									isSelectionMode={isSelectionMode}
									onSortChange={onSortChange}
									selection={selection}
									getRowLabel={getRowLabel}
									focusedCell={focusedCell}
									onFocusedCellChange={setFocusedCell}
								/>
							}
						/>

						<DataTableCursorFooter
							testId={testId}
							pageIndex={pageIndex}
							size={size}
							onSizeChange={onSizeChange}
							pageRowCount={rows.length}
							totalCount={totalCount}
							hasPreviousPage={hasPreviousPage}
							hasNextPage={hasNextPage}
							isPaginationPending={isPaginationPending}
							onNextPage={onNextPage}
							onPreviousPage={onPreviousPage}
							disabled={isSelectionMode}
							disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
							variant={phoneFooterVariant(phoneCard)}
						/>
					</div>
				</PreviousRowsProvider>
			</QueryDisplay>
		</div>
	);
};
