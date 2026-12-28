import { Table } from '~/components/ui/table';

import {
	columnDisplayMeta,
	resolveColumnWidth,
	SELECTION_COLUMN_WIDTH,
	tableMinWidth,
} from './column-display-meta';
import type { TanStackTable } from './column-type';
import { DataTableBodyRows } from './data-table-body-rows';
import type { FocusedCell } from './data-table-body-rows';
import { DataTableHeaderRow } from './data-table-header-row';
import type { SortState } from './sort-descriptor';
import type { TableRowHeight } from './table-row-height';
import { useRowsBusy } from './use-previous-rows';
import type { UseRowSelectionResult } from './use-row-selection';

export type DataTableGridProps<TData extends { id: string }> = {
	testId: string;
	ariaLabel: string;
	table: TanStackTable<TData>;
	matchedBreakpoints: ReadonlySet<number>;
	resolvedRowHeight: TableRowHeight;
	isSelectionMode: boolean;
	onSortChange: (nextSort: SortState | undefined) => void;
	selection?: UseRowSelectionResult;
	getRowLabel: (row: TData) => string;
	focusedCell: FocusedCell;
	onFocusedCellChange: (nextFocusedCell: FocusedCell) => void;
};

/** What the select-all box shows for `selected` rows out of `visible`. */
const selectionExtent = (selected: number, visible: number) => ({
	allRowsSelected: visible > 0 && selected === visible,
	hasPartialSelection: selected > 0 && selected < visible,
});

/** Whether any visible column has a pixel width (table-layout:fixed applies). */
const hasFixedWidthColumn = <TData extends { id: string }>(
	table: TanStackTable<TData>,
): boolean =>
	table
		.getVisibleLeafColumns()
		.some(
			(column) => typeof columnDisplayMeta(column.columnDef).width === 'number',
		);

/** Each visible column's width in px, `undefined` for a fluid one. */
const visibleColumnWidths = <TData extends { id: string }>(
	table: TanStackTable<TData>,
	matchedBreakpoints: ReadonlySet<number>,
) =>
	table.getVisibleLeafColumns().map((column) => ({
		id: column.id,
		width: resolveColumnWidth(
			columnDisplayMeta(column.columnDef),
			matchedBreakpoints,
		),
	}));

/** One `<col>` per visible column, plus the selection column. */
const DataTableColgroup = ({
	widths,
	hasSelection,
}: {
	widths: readonly { id: string; width: number | undefined }[];
	hasSelection: boolean;
}) => (
	<colgroup>
		{hasSelection ? (
			<col style={{ width: `${SELECTION_COLUMN_WIDTH}px` }} />
		) : null}
		{widths.map(({ id, width }) => (
			<col key={id} style={width ? { width } : undefined} />
		))}
	</colgroup>
);

/** The `<table>` itself: colgroup plus the header and body rows, with the
 * selection derivations they share. Extracted from `DataTable` verbatim —
 * same DOM, same handlers. */
export const DataTableGrid = <TData extends { id: string }>({
	testId,
	ariaLabel,
	table,
	matchedBreakpoints,
	resolvedRowHeight,
	isSelectionMode,
	onSortChange,
	selection,
	getRowLabel,
	focusedCell,
	onFocusedCellChange,
}: DataTableGridProps<TData>) => {
	// "use no memo" — derives every cell of the grid from the mutable TanStack
	// `table` instance each render; see data-table.tsx for the full rationale.
	'use no memo';
	const isBusy = useRowsBusy();
	const hasSelection = selection != null;

	const widths = visibleColumnWidths(table, matchedBreakpoints);
	const hasFixedColumns = hasFixedWidthColumn(table);

	const tableSort = table.state.sorting.at(0);
	const rowModels = table.getRowModel().rows;
	const visibleRowIds = rowModels.map((row) => row.id);
	const selectedRowIds = selection?.rowSelection ?? {};
	const selectedVisibleRowIds = visibleRowIds.filter(
		(rowId) => selectedRowIds[rowId],
	);
	const { allRowsSelected, hasPartialSelection } = selectionExtent(
		selectedVisibleRowIds.length,
		visibleRowIds.length,
	);

	const totalCellsPerRow =
		table.getVisibleLeafColumns().length + (hasSelection ? 1 : 0);

	const handleToggleSelectAll = (): void => {
		if (!selection) {
			return;
		}

		selection.onSelectionChange(
			allRowsSelected || visibleRowIds.length === 0
				? new Set()
				: new Set(visibleRowIds),
		);
	};

	const handleToggleRowSelection = (rowId: string): void => {
		if (!selection) {
			return;
		}

		const nextSelection = new Set(selectedVisibleRowIds);
		if (selectedRowIds[rowId]) {
			nextSelection.delete(rowId);
		} else {
			nextSelection.add(rowId);
		}

		selection.onSelectionChange(nextSelection);
	};

	return (
		<Table
			aria-label={ariaLabel}
			aria-busy={isBusy}
			role="grid"
			className="publy-data-table"
			data-testid={`${testId}-rows`}
			data-slot="table"
			data-row-height={resolvedRowHeight}
			data-fixed-columns={hasFixedColumns ? '' : undefined}
			style={{
				minWidth: tableMinWidth(
					widths.map((column) => column.width),
					hasSelection,
				),
			}}
		>
			<DataTableColgroup widths={widths} hasSelection={hasSelection} />
			<DataTableHeaderRow
				table={table}
				tableSort={tableSort}
				isSelectionMode={isSelectionMode}
				onSortChange={onSortChange}
				selectionHeader={
					hasSelection
						? {
								allRowsSelected,
								hasPartialSelection,
								onToggleSelectAll: handleToggleSelectAll,
							}
						: undefined
				}
			/>
			<DataTableBodyRows
				rowModels={rowModels}
				totalCellsPerRow={totalCellsPerRow}
				focusedCell={focusedCell}
				onFocusedCellChange={onFocusedCellChange}
				rowSelection={
					hasSelection
						? {
								selectedRowIds,
								onToggleRowSelection: handleToggleRowSelection,
								getRowLabel,
							}
						: undefined
				}
			/>
		</Table>
	);
};
