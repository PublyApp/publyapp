import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SortMenu, type SortColumns } from '~/components/list/sort-menu';

import { columnDisplayMeta } from './column-display-meta';
import type { TanStackTable } from './column-type';
import type { SortState } from './sort-descriptor';

/** The list pages' Sort button for a table drawn as cards, which has no column
 * header to click: it offers the table's sortable columns, one sort in the
 * same place (`onSortChange`) as the header's. */
const DataTablePhoneSort = <TData extends { id: string }>({
	table,
	sort,
	onSortChange,
	disabled,
	disabledTitle,
}: {
	table: TanStackTable<TData>;
	sort: SortState;
	onSortChange: (next: SortState | undefined) => void;
	/** Rows are ticked: the sort is locked, as the header's sort is. */
	disabled?: boolean;
	disabledTitle?: string;
}) => {
	// "use no memo" — reads the mutable TanStack `table` instance during render.
	'use no memo';
	const { t } = useTranslation('common');
	const sortable = table
		.getAllLeafColumns()
		.filter((column) => column.getCanSort());
	if (sortable.length === 0) {
		return null;
	}

	const columns: SortColumns = new Map(
		sortable.map((column) => [
			column.id,
			{
				label: String(column.columnDef.header),
				icon: columnDisplayMeta(column.columnDef).icon,
			},
		]),
	);
	return (
		<SortMenu
			sort={
				columns.has(sort.id)
					? { id: sort.id, desc: sort.order === 'desc' }
					: undefined
			}
			onSort={([next]) =>
				onSortChange(next && { id: next.id, order: next.desc ? 'desc' : 'asc' })
			}
			columns={columns}
			ids={sortable.map((column) => column.id)}
			defaultLabel={t('list-sort-default')}
			disabled={disabled}
			disabledTitle={disabledTitle}
		/>
	);
};

/** The toolbar's end slot on a phone: the Sort button comes first. */
export const DataTablePhoneToolbarEnd = <TData extends { id: string }>({
	table,
	sort,
	onSortChange,
	disabled,
	disabledTitle,
	children,
}: {
	table: TanStackTable<TData>;
	sort: SortState;
	onSortChange: (next: SortState | undefined) => void;
	disabled?: boolean;
	disabledTitle?: string;
	children: ReactNode;
}) => (
	<>
		<DataTablePhoneSort
			table={table}
			sort={sort}
			onSortChange={onSortChange}
			disabled={disabled}
			disabledTitle={disabledTitle}
		/>
		{children}
	</>
);
