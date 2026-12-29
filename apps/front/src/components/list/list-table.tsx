import {
	DataTable,
	type DataTableColumn,
	type DataTableSorting,
	type SortDirection,
} from '@radandevist/radan-ui/data-table';
import {
	IconArrowsSort,
	IconDots,
	IconExternalLink,
	type TablerIcon,
} from '@tabler/icons-react';
import type { ColumnSort, SortingState } from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
	usePreviousRows,
	usePreviousRowsProps,
	useRowsBusy,
} from '~/components/table/use-previous-rows';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { cn } from '~/lib/utils';

import {
	type ColumnSpecs,
	type ListColumn,
	type ListSelection,
	openerFor,
} from './list-types';

const defaultRowLabel = <T,>(row: T): string =>
	(row as { name?: string }).name ?? (row as { id: string }).id;

export type HeadCell = {
	id: string;
	label: ReactNode;
	icon: TablerIcon;
	canSort: boolean;
	/** The direction a first click asks for, read when the header is clicked. */
	firstDirection: () => SortDirection;
	/** Why the title cannot be sorted right now (rows are ticked). */
	lockedTitle?: string;
};

/** What a first click on a column sorts by: text A to Z, anything else (a
 * number, a date) from the largest. It follows the first value in the first
 * ten rows, as the table library the lists used before did. */
const firstDirectionOf = <T,>(
	column: ListColumn<T>,
	data: readonly T[],
): SortDirection => {
	for (const row of data.slice(0, 10)) {
		const value = column.value?.(row);
		if (value !== null && value !== undefined) {
			return typeof value === 'string' ? 'asc' : 'desc';
		}
	}
	return 'desc';
};

/**
 * A list table's header cells, ids and rows. The rows come sorted by the
 * caller; a header click only asks for a sort (`ListTable`). Cell renderers are
 * called as plain functions here, during the page's render: mounted as
 * components they would be fresh types on every render and remount the cell,
 * closing an open row menu (#2268).
 */
export const useListTable = <T extends { id: string }>({
	data,
	columns,
	actions,
	specs,
	lockedTitle,
}: {
	data: T[];
	columns: ListColumn<T>[];
	actions?: (row: T) => ReactNode;
	specs: ColumnSpecs;
	/** Set while rows are ticked: sorting would drop them, so no header sorts. */
	lockedTitle?: string;
}) => {
	const { t } = useTranslation('common');
	const head: HeadCell[] = columns.map((column) => ({
		id: column.id,
		label: column.header,
		icon: specs.get(column.id)?.icon ?? IconArrowsSort,
		canSort: column.sortable !== false && !lockedTitle,
		firstDirection: () => firstDirectionOf(column, data),
		lockedTitle,
	}));
	if (actions) {
		head.push({
			id: 'actions',
			label: <span className="sr-only">{t('actions')}</span>,
			icon: IconDots,
			canSort: false,
			firstDirection: () => 'asc',
			lockedTitle,
		});
	}

	return {
		head,
		ids: head.map((cell) => cell.id),
		rows: data.map((row) => ({
			id: row.id,
			original: row,
			cells: [
				...columns.map((column) => ({
					id: `${row.id}_${column.id}`,
					columnId: column.id,
					node: column.cell(row),
				})),
				...(actions
					? [
							{
								id: `${row.id}_actions`,
								columnId: 'actions',
								node: actions(row),
							},
						]
					: []),
			],
		})),
	};
};

/** A column whose first direction is read when its header is clicked, never on
 * a render: a column's `value` may throw on rows that are not what they claim
 * to be (tests give strings where a Date is typed), and it costs a pass over
 * ten rows per column. A plain
 * helper, not a getter in the component: the React Compiler cannot lower one. */
const withLazyDirection = (
	column: Omit<DataTableColumn, 'firstDirection'>,
	read: () => SortDirection,
): DataTableColumn =>
	Object.defineProperty({ ...column }, 'firstDirection', {
		get: read,
		enumerable: true,
	});

const areAllSelected = (
	rows: readonly { id: string }[],
	selection: ListSelection | undefined,
): boolean =>
	rows.length > 0 &&
	selection !== undefined &&
	rows.every((row) => selection.selectedIds.has(row.id));

type TableRowData = {
	id: string;
	cells: { id: string; columnId: string; node: ReactNode }[];
};

/** One row: the keyboard stop (Enter opens, the arrows walk the rows), the
 * first cell with its checkbox and Open button. */
const ListRow = ({
	row,
	rowIndex,
	onOpen,
	openLabel,
	selection,
	rowLabel,
}: {
	row: TableRowData;
	rowIndex: number;
	/** Absent for a row that cannot be opened: no Open button, Enter ignored. */
	onOpen?: () => void;
	openLabel: string;
	selection?: ListSelection;
	rowLabel: string;
}) => {
	const { t } = useTranslation('common');
	return (
		<DataTable.Row
			tabIndex={0}
			data-slot="table-row"
			onKeyDown={(event) => {
				if (event.target !== event.currentTarget) {
					return;
				}
				if (event.key === 'Enter') {
					onOpen?.();
					return;
				}
				// Vertical arrow navigation (shell F3): the rows are the grid's
				// keyboard stops, so ArrowDown/ArrowUp/Home/End walk them.
				const rows = event.currentTarget
					.closest('tbody')
					?.querySelectorAll<HTMLElement>('tr[data-slot="table-row"]');
				if (!rows) {
					return;
				}
				let next: HTMLElement | null = null;
				if (event.key === 'ArrowDown') {
					next = rows.item(rowIndex + 1);
				} else if (event.key === 'ArrowUp') {
					next = rows.item(rowIndex - 1);
				} else if (event.key === 'Home') {
					next = rows.item(0);
				} else if (event.key === 'End') {
					next = rows.item(rows.length - 1);
				}
				if (next) {
					event.preventDefault();
					next.focus();
				}
			}}
			className="outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring/50"
		>
			{row.cells.map((cell, index) => (
				<DataTable.Cell
					key={cell.id}
					data-slot="table-cell"
					// The 40px actions column holds a 28px trigger: 6px of padding
					// each side centres it instead of the 8px default (#806).
					className={cn(cell.columnId === 'actions' && 'px-1.5')}
				>
					{index === 0 ? (
						<div className="flex min-w-0 items-center justify-between gap-1">
							<div className="flex min-w-0 items-center gap-2">
								{selection ? (
									<Checkbox
										checked={selection.selectedIds.has(row.id)}
										aria-label={t('list-select-row', { name: rowLabel })}
										onCheckedChange={() => selection.onToggle(row.id)}
									/>
								) : null}
								<span className="min-w-0 truncate whitespace-nowrap">
									{cell.node}
								</span>
							</div>
							{onOpen ? (
								<Button
									variant="outline"
									className="h-7 shrink-0 gap-1 rounded-[var(--publy-radius-control)] px-2.5 text-xs text-muted-foreground opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-foreground [&_svg]:size-3.5"
									onClick={onOpen}
									aria-label={openLabel}
								>
									<IconExternalLink aria-hidden="true" className="size-3.5" />
									{t('list-open')}
								</Button>
							) : null}
						</div>
					) : (
						cell.node
					)}
				</DataTable.Cell>
			))}
		</DataTable.Row>
	);
};

const idWithin = (testId: string | undefined, part: string) =>
	testId ? `${testId}-${part}` : undefined;

const toTableSort = (sorted: ColumnSort | undefined): DataTableSorting =>
	sorted ? { id: sorted.id, direction: sorted.desc ? 'desc' : 'asc' } : null;

const fromTableSort = (next: DataTableSorting): SortingState =>
	next ? [{ id: next.id, desc: next.direction === 'desc' }] : [];

/** The select-all box in the first header: ticked when every row is. */
const SelectAll = ({
	rows,
	selection,
}: {
	rows: readonly { id: string }[];
	selection: ListSelection;
}) => {
	const { t } = useTranslation('common');
	const isPrevious = usePreviousRows();
	return (
		<Checkbox
			// The library puts 8px after a lead, the header always had 6.
			className="-mr-0.5"
			checked={areAllSelected(rows, selection)}
			disabled={isPrevious}
			aria-label={t('list-select-all')}
			onCheckedChange={() => selection.onToggleAll(rows.map((r) => r.id))}
		/>
	);
};

/** The library's columns from the header cells. A sorted column keeps its
 * arrow while rows are ticked (the library draws it only on a sortable column;
 * `onSorting` ignores the click then). */
const toColumns = (
	head: HeadCell[],
	specs: ColumnSpecs,
	sortedId: string | undefined,
	lead: ReactNode,
): DataTableColumn[] =>
	head.map((cell, index) =>
		withLazyDirection(
			{
				id: cell.id,
				width: specs.get(cell.id)?.width,
				icon: cell.icon,
				label: cell.lockedTitle ? (
					<span title={cell.lockedTitle}>{cell.label}</span>
				) : (
					cell.label
				),
				sortable: cell.canSort || sortedId === cell.id,
				lead: index === 0 ? lead : undefined,
			},
			cell.firstDirection,
		),
	);

/**
 * A generic list table on radan-ui's `DataTable`: the pinned header and
 * totals, a sticky first column, and the meta cards below `md`. The page
 * scrolls, never the table (radan-ui's table-scroll rule): the card grows with
 * its rows, the header sticks under the toolbar and the totals above the
 * pager, and only the sideways scroll lives in the table.
 */
export const ListTable = <T extends { id: string }>({
	ariaLabel,
	testId,
	specs,
	ids,
	rows,
	head,
	sorting,
	onSortingChange,
	totals,
	onOpen,
	canOpen,
	openLabel,
	rowLabel,
	selection,
	empty,
	cards,
	onMove,
}: {
	ariaLabel: string;
	testId?: string;
	specs: ColumnSpecs;
	ids: string[];
	rows: (TableRowData & { original: T })[];
	head: HeadCell[];
	sorting: SortingState;
	onSortingChange: (next: SortingState) => void;
	totals: ReadonlyMap<string, string>;
	onOpen: (row: T) => void;
	/** Rows it rejects offer no open affordance; every row opens by default. */
	canOpen?: (row: T) => boolean;
	openLabel: (row: T) => string;
	rowLabel?: (row: T) => string;
	selection?: ListSelection;
	empty: ReactNode;
	cards: ReactNode;
	onMove: (from: string, before: string) => void;
}) => {
	const { t } = useTranslation('common');
	const isBusy = useRowsBusy();
	const isPrevious = usePreviousRows();
	const bodyProps = usePreviousRowsProps();
	const getRowLabel = rowLabel ?? defaultRowLabel;
	const opener = openerFor(onOpen, canOpen);
	const sorted = sorting[0];
	const locked = head.some((cell) => cell.lockedTitle);
	const lead = selection ? (
		<SelectAll rows={rows} selection={selection} />
	) : undefined;

	return (
		<DataTable
			columns={toColumns(head, specs, sorted?.id, lead)}
			sorting={toTableSort(sorted)}
			onSorting={(next) => {
				if (!locked) {
					onSortingChange(fromTableSort(next));
				}
			}}
		>
			<DataTable.Table
				role="group"
				aria-label={ariaLabel}
				aria-busy={isBusy}
				data-testid={idWithin(testId, 'card')}
				// A short list keeps the 280px the card always had, not the library's 320.
				// The totals are the previous rows' too: their table body is dimmed with
				// them, never the pinned box (it must stay opaque over the rows).
				className={cn(
					'min-h-[280px]',
					isPrevious &&
						'[&_[data-grid-foot]_tbody]:opacity-60 [&_[data-grid-foot]_tbody]:transition-opacity motion-reduce:[&_[data-grid-foot]_tbody]:transition-none',
				)}
			>
				<DataTable.Head
					top="md:top-[calc(var(--search-height,0px)+var(--pinned-top))]"
					onMove={onMove}
					data-pinned-head=""
					data-scroll-restoration-id="list-head"
					className="print:static"
				/>
				<DataTable.Body
					data-testid={idWithin(testId, 'rows')}
					data-scroll-restoration-id="list-rows"
					inert={bodyProps.inert}
					// A flex column, so the table grows to the card's height and its
					// spacer row carries the vertical rules down to the totals: the
					// library's percentage height needs a bounded parent, which a page
					// that scrolls never is.
					className={cn(
						'flex flex-col [&>table]:flex-auto',
						bodyProps.className,
					)}
				>
					{rows.length === 0 ? (
						<DataTable.Empty>{empty}</DataTable.Empty>
					) : (
						rows.map((row, rowIndex) => (
							<ListRow
								key={row.id}
								row={row}
								rowIndex={rowIndex}
								onOpen={opener(row.original)}
								openLabel={openLabel(row.original)}
								selection={selection}
								rowLabel={getRowLabel(row.original)}
							/>
						))
					)}
				</DataTable.Body>
				{/* No totals, no foot: an empty 40px bar with rules and no text is
				    not a summary. */}
				{ids.some((id) => totals.has(id)) ? (
					// `contents`: the group names the totals table and adds no box.
					<div role="group" aria-label={t('list-summary')} className="contents">
						<DataTable.Footer
							totals={totals}
							bottom="md:bottom-[var(--list-pager,0px)]"
							// One line at the top of the 40px row, as the totals always sat.
							className="print:static [&_td]:py-1.5 [&_td]:align-top"
						/>
					</div>
				) : null}
			</DataTable.Table>
			{cards}
		</DataTable>
	);
};
