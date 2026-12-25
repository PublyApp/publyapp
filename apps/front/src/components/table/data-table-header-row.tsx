import {
	IconArrowDown,
	IconArrowUp,
	IconArrowsSort,
} from '@tabler/icons-react';
import type { KeyboardEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '~/components/ui/checkbox';
import { TableHead, TableHeader, TableRow } from '~/components/ui/table';

import { columnDisplayMeta, resolveAriaSortState } from './column-display-meta';
import type { TanStackTable } from './column-type';
import { renderColumnDef } from './render-column-def';
import type { SortState } from './sort-descriptor';
import { usePreviousRows } from './use-previous-rows';

// v9 moved RowData to table-core; this alias keeps the constraint local.
type RowData = Record<string, unknown>;

/** A new column sorts ascending; the sorted one flips. */
const toggledSort = (
	tableSort: { id: string; desc: boolean } | undefined,
	columnId: string,
): SortState => {
	if (tableSort?.id !== columnId) {
		return { id: columnId, order: 'asc' };
	}
	return { id: columnId, order: tableSort.desc ? 'asc' : 'desc' };
};

const renderSortIcon = (
	tableSort: { id: string; desc: boolean } | undefined,
	columnId: string,
): ReactNode => {
	if (tableSort?.id !== columnId) {
		return <IconArrowsSort data-slot="table-sort-icon" />;
	}

	if (tableSort.desc) {
		return <IconArrowDown data-slot="table-sort-icon" />;
	}
	return <IconArrowUp data-slot="table-sort-icon" />;
};

/** Select-all checkbox state for the header's leading selection cell. Omitted
 * entirely when the table has no selection. */
type SelectionHeaderState = {
	allRowsSelected: boolean;
	hasPartialSelection: boolean;
	onToggleSelectAll: () => void;
};

const SelectAllCell = ({
	allRowsSelected,
	hasPartialSelection,
	onToggleSelectAll,
}: SelectionHeaderState) => {
	const { t } = useTranslation('common');
	const isPrevious = usePreviousRows();
	return (
		<TableHead
			data-slot="table-selection-cell"
			aria-label={t('row-selection-column')}
		>
			<Checkbox
				checked={allRowsSelected}
				disabled={isPrevious}
				indeterminate={hasPartialSelection}
				onCheckedChange={() => {
					onToggleSelectAll();
				}}
				aria-label={t('select-all-rows')}
			/>
		</TableHead>
	);
};

type HeaderCellProps<TData extends RowData> = {
	header: TanStackTable<TData>['getHeaderGroups'] extends () => (infer G)[]
		? G extends { headers: (infer H)[] }
			? H
			: never
		: never;
	tableSort: { id: string; desc: boolean } | undefined;
	onSort: (columnId: string) => void;
};

/** One column header: icon, label and sort arrow, sortable by click or key. */
const ColumnHeaderCell = <TData extends RowData>({
	header,
	tableSort,
	onSort,
}: HeaderCellProps<TData>) => {
	// "use no memo" — reads the mutable TanStack column instance during render.
	'use no memo';
	const canSort = header.column.getCanSort();
	const displayMeta = columnDisplayMeta(header.column.columnDef);
	const HeaderIcon = displayMeta.icon;
	const handleKeyDown = (event: KeyboardEvent<HTMLTableCellElement>): void => {
		if (event.key !== 'Enter' && event.key !== ' ') {
			return;
		}

		event.preventDefault();
		onSort(header.id);
	};

	return (
		<TableHead
			data-slot={canSort ? 'table-sortable-column-header' : 'table-column'}
			data-align={displayMeta.align}
			onClick={canSort ? () => onSort(header.id) : undefined}
			onKeyDown={canSort ? handleKeyDown : undefined}
			tabIndex={canSort ? 0 : undefined}
			aria-sort={
				canSort ? resolveAriaSortState(tableSort, header.id) : undefined
			}
			className={`${canSort ? 'cursor-pointer' : ''} ${
				displayMeta.cellClassName ?? ''
			}`}
		>
			<div
				className={
					displayMeta.align === 'center'
						? 'flex items-center justify-center'
						: 'inline-flex items-center gap-1.5'
				}
			>
				{HeaderIcon ? (
					<HeaderIcon
						aria-hidden="true"
						data-slot="table-header-icon"
						className="size-3.5 shrink-0"
					/>
				) : null}
				{renderColumnDef(header.column.columnDef.header, header.getContext())}
				{canSort ? renderSortIcon(tableSort, header.id) : null}
			</div>
		</TableHead>
	);
};

export type DataTableHeaderRowProps<TData extends RowData> = {
	table: TanStackTable<TData>;
	tableSort: { id: string; desc: boolean } | undefined;
	isSelectionMode: boolean;
	onSortChange: (nextSort: SortState | undefined) => void;
	selectionHeader?: SelectionHeaderState;
};

/** The sortable header row (plus the select-all cell). Extracted from
 * `DataTable` verbatim — same DOM, same handlers. */
export const DataTableHeaderRow = <TData extends RowData>({
	table,
	tableSort,
	isSelectionMode,
	onSortChange,
	selectionHeader,
}: DataTableHeaderRowProps<TData>) => {
	// "use no memo" — reads the mutable TanStack `table` instance during
	// render (header groups); compiler memoization skipped this component's
	// body when only the parent re-rendered. Full explanation in data-table.tsx.
	'use no memo';

	const handleSort = (columnId: string): void => {
		if (isSelectionMode) {
			return;
		}

		onSortChange(toggledSort(tableSort, columnId));
	};

	return (
		<TableHeader>
			<TableRow>
				{selectionHeader ? <SelectAllCell {...selectionHeader} /> : null}
				{table
					.getHeaderGroups()
					.flatMap((headerGroup) =>
						headerGroup.headers.map((header) => (
							<ColumnHeaderCell
								key={header.id}
								header={header}
								tableSort={tableSort}
								onSort={handleSort}
							/>
						)),
					)}
			</TableRow>
		</TableHeader>
	);
};
