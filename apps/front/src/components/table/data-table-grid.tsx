import { Checkbox } from '@radandevist/radan-ui/checkbox';
import {
	DataTable as Library,
	type DataTableColumn,
	type DataTableRowHeight,
	type DataTableSorting,
} from '@radandevist/radan-ui/data-table';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '~/lib/utils';

import { columnDisplayMeta, resolveColumnWidth } from './column-display-meta';
import type { Row, TanStackTable } from './column-type';
import { renderColumnDef } from './render-column-def';
import type { SortState } from './sort-descriptor';
import { usePreviousRows, usePreviousRowsProps } from './use-previous-rows';
import type { UseRowSelectionResult } from './use-row-selection';

type RowData = Record<string, unknown>;

/** The select-all box of the first header: ticked when every row is, dashed when some are. */
const SelectAll = ({
	rowIds,
	selection,
}: {
	rowIds: readonly string[];
	selection: UseRowSelectionResult;
}) => {
	const { t } = useTranslation('common');
	const isPrevious = usePreviousRows();
	const picked = rowIds.filter((id) => selection.rowSelection[id]).length;
	const all = rowIds.length > 0 && picked === rowIds.length;
	return (
		<Checkbox
			// The library puts 8px after a lead, the header always had 6.
			className="-mr-0.5"
			checked={all}
			indeterminate={picked > 0 && !all}
			readOnly={isPrevious}
			aria-label={t('select-all-rows')}
			onCheckedChange={() =>
				selection.onSelectionChange(all ? new Set() : new Set(rowIds))
			}
		/>
	);
};

/** One body row; its first cell carries the row's selection box. */
const GridRow = <TData extends RowData>({
	row,
	selection,
	label,
}: {
	row: Row<TData>;
	selection?: UseRowSelectionResult;
	label: string;
}) => {
	const { t } = useTranslation('common');
	const picked = Boolean(selection?.rowSelection[row.id]);
	return (
		<Library.Row
			data-slot="table-row"
			data-state={picked ? 'selected' : undefined}
			className="data-[state=selected]:bg-[var(--publy-primary-soft)]"
		>
			{row.getVisibleCells().map((cell, index) => {
				const meta = columnDisplayMeta(cell.column.columnDef);
				const content = renderColumnDef(
					cell.column.columnDef.cell,
					cell.getContext(),
				);
				return (
					<Library.Cell
						key={cell.id}
						data-slot="table-cell"
						className={cn(
							// A 40px menu column holds a 28px trigger: 6px each side centres it.
							meta.align === 'center' && 'px-1.5',
							meta.cellClassName,
						)}
					>
						{index === 0 && selection ? (
							<div className="flex min-w-0 items-center gap-2">
								<Checkbox
									checked={picked}
									onCheckedChange={() =>
										selection.onSelectionChange(toggled(selection, row.id))
									}
									aria-label={t('select-row-named', { name: label })}
								/>
								<div className="min-w-0 flex-1">{content}</div>
							</div>
						) : (
							content
						)}
					</Library.Cell>
				);
			})}
		</Library.Row>
	);
};

/** The ticked ids with one flipped, the others kept. */
const toggled = (selection: UseRowSelectionResult, id: string): Set<string> => {
	const next = new Set(
		Object.keys(selection.rowSelection).filter(
			(key) => selection.rowSelection[key],
		),
	);
	if (next.has(id)) {
		next.delete(id);
	} else {
		next.add(id);
	}
	return next;
};

/** What a header click reports, in the table's own sort words. The library's
 * third click (no sort) goes back to A to Z on the same column. */
const toSortState = (
	next: DataTableSorting,
	current: { id: string } | undefined,
): SortState | undefined => {
	if (next) {
		return { id: next.id, order: next.direction };
	}
	return current ? { id: current.id, order: 'asc' } : undefined;
};

export type DataTableGridProps<TData extends RowData> = {
	testId: string;
	ariaLabel: string;
	table: TanStackTable<TData>;
	matchedBreakpoints: ReadonlySet<number>;
	rowHeight: DataTableRowHeight;
	/** Rows are ticked: no header sorts, and the lock reason shows over the words. */
	lockedTitle?: string;
	onSortChange: (nextSort: SortState | undefined) => void;
	selection?: UseRowSelectionResult;
	getRowLabel: (row: TData) => string;
	/** The folded columns, for the cells that move under the name (`data-hidden-columns`). */
	hiddenColumns: string;
	/** What a phone shows instead of the table. */
	cards?: ReactNode;
};

/**
 * The table on radan-ui's `DataTable`: pinned header, sticky first column, the
 * page scrolls and only the sideways scroll lives in the table. Read once per
 * render from the TanStack instance (`'use no memo'`, see `data-table.tsx`).
 */
export const DataTableGrid = <TData extends RowData>({
	testId,
	ariaLabel,
	table,
	matchedBreakpoints,
	rowHeight,
	lockedTitle,
	onSortChange,
	selection,
	getRowLabel,
	hiddenColumns,
	cards,
}: DataTableGridProps<TData>) => {
	'use no memo';
	const bodyProps = usePreviousRowsProps();
	const isBusy = usePreviousRows();
	const rows = table.getRowModel().rows;
	const sorted = table.state.sorting.at(0);
	const headers = new Map(
		table
			.getHeaderGroups()
			.flatMap((group) => group.headers)
			.map((header) => [header.column.id, header]),
	);
	const lead = selection ? (
		<SelectAll rowIds={rows.map((row) => row.id)} selection={selection} />
	) : undefined;

	const columns: DataTableColumn[] = table
		.getVisibleLeafColumns()
		.map((column, index) => {
			const meta = columnDisplayMeta(column.columnDef);
			const header = headers.get(column.id);
			const label = header
				? renderColumnDef(column.columnDef.header, header.getContext())
				: column.id;
			return {
				id: column.id,
				width: resolveColumnWidth(meta, matchedBreakpoints),
				icon: meta.icon,
				label: lockedTitle ? <span title={lockedTitle}>{label}</span> : label,
				sortable: column.getCanSort() && !lockedTitle,
				lead: index === 0 ? lead : undefined,
			};
		});

	return (
		<Library
			columns={columns}
			rowHeight={rowHeight}
			navigation="grid"
			sorting={
				sorted
					? { id: sorted.id, direction: sorted.desc ? 'desc' : 'asc' }
					: null
			}
			onSorting={(next) => onSortChange(toSortState(next, sorted))}
		>
			{cards ?? (
				<Library.Table
					aria-label={ariaLabel}
					aria-busy={isBusy || undefined}
					data-testid={`${testId}-card`}
					data-hidden-columns={hiddenColumns}
				>
					<Library.Head
						top="md:top-[calc(var(--search-height,0px)+var(--pinned-top))]"
						data-pinned-head=""
						className="print:static"
					/>
					<Library.Body
						data-testid={`${testId}-rows`}
						inert={bodyProps.inert}
						className={bodyProps.className}
					>
						{rows.map((row) => (
							<GridRow
								key={row.id}
								row={row}
								selection={selection}
								label={getRowLabel(row.original)}
							/>
						))}
					</Library.Body>
				</Library.Table>
			)}
		</Library>
	);
};
