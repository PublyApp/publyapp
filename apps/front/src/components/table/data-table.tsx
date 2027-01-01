import type { TablerIcon } from '@tabler/icons-react';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
	type Narrowing,
	narrowingCause,
} from '~/components/list/list-narrowing';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { resolveQueryError } from '~/lib/server/query-error-resolver';

import { columnDisplayMeta } from './column-display-meta';
import {
	getCoreRowModel,
	useLegacyTable as useReactTable,
} from './column-type';
import type { ColumnDef } from './column-type';
import {
	DataTableCursorFooter,
	DataTablePager,
	DataTablePage,
	type DataTablePlacement,
	DataTableToolbar,
	SELECTION_LOCKED_TITLE_KEY,
} from './data-table-chrome';
import { DataTableGrid } from './data-table-grid';
import {
	hasPhoneSort,
	usePhoneCard,
	type DataTablePhoneCard,
} from './data-table-phone-card';
import {
	DataTablePhoneCards,
	DataTablePhoneTopMark,
} from './data-table-phone-cards';
import { DataTablePhoneToolbarEnd } from './data-table-phone-sort';
import { DataTableStates } from './data-table-states';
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
import { useRetreatFromEmptyPage } from './use-retreat-from-empty-page';
import type { UseRowSelectionResult } from './use-row-selection';

// v9 moved VisibilityState to table-core; this alias keeps the type local.
type VisibilityState = Record<string, boolean>;

export type { TableRowHeight };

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
	/** `card` when the table sits among other content, so its pager stays in the flow. */
	placement?: DataTablePlacement;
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
/** Which columns fold at the current width, for the table and for the cells that move under the name. */
const useColumnFolding = <TData extends { id: string }>(
	columns: ColumnDef<TData>[],
) => {
	const displayBreakpoints = useMemo(
		() => collectDisplayBreakpoints(columns),
		[columns],
	);
	const matchedBreakpoints = useMatchedBreakpoints(displayBreakpoints);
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
	const hiddenColumns = Object.keys(columnVisibility)
		.filter((id) => !columnVisibility[id])
		.join(' ');
	return { matchedBreakpoints, columnVisibility, hiddenColumns };
};

const resolveRowHeight = (
	rowHeight: TableRowHeight | undefined,
	density: DataTableProps<{ id: string }>['density'],
): TableRowHeight => {
	if (rowHeight != null) {
		return rowHeight;
	}
	return density != null
		? DENSITY_TO_ROW_HEIGHT[density]
		: TABLE_DEFAULT_ROW_HEIGHT;
};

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
	placement = 'page',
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
	const { matchedBreakpoints, columnVisibility, hiddenColumns } =
		useColumnFolding(columns);
	const resolvedRowHeight = resolveRowHeight(rowHeight, density);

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

	const lockedTitle = isSelectionMode
		? t(SELECTION_LOCKED_TITLE_KEY)
		: undefined;

	return (
		<DataTablePage testId={testId} placement={placement}>
			{(setToolbarHeight) => (
				<>
					<DataTablePhoneTopMark
						pageIndex={pageIndex}
						isPrevious={list.isPrevious}
					/>
					<DataTableToolbar
						testId={testId}
						onHeightChange={setToolbarHeight}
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
							<DataTableGrid
								testId={testId}
								ariaLabel={ariaLabel}
								table={table}
								matchedBreakpoints={matchedBreakpoints}
								rowHeight={resolvedRowHeight}
								lockedTitle={lockedTitle}
								onSortChange={onSortChange}
								selection={selection}
								getRowLabel={getRowLabel}
								hiddenColumns={hiddenColumns}
								cards={
									phoneCard ? (
										<div
											className="contents"
											data-phone-cards=""
											data-hidden-columns={hiddenColumns}
											data-testid={`${testId}-card`}
										>
											<DataTablePhoneCards
												testId={testId}
												rows={rows}
												card={phoneCard}
												selection={selection}
												getRowLabel={getRowLabel}
											/>
										</div>
									) : undefined
								}
							/>
							<DataTablePager placement={placement}>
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
								/>
							</DataTablePager>
						</PreviousRowsProvider>
					</QueryDisplay>
				</>
			)}
		</DataTablePage>
	);
};
