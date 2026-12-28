import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SortMenu, type SortColumns } from '~/components/list/sort-menu';

import { columnDisplayMeta } from './column-display-meta';
import type { TanStackTable } from './column-type';
import type { SortState } from './sort-descriptor';

/** The list pages' Sort button for a table drawn as cards, which has no column
 * header to click: it offers the table's sortable columns, one sort in the
 * same place (`onSortChange`) as the header's. */
export const DataTablePhoneSort = <TData extends { id: string }>({
	table,
	sort,
	onSortChange,
}: {
	table: TanStackTable<TData>;
	sort: SortState;
	onSortChange: (next: SortState | undefined) => void;
}) => {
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
			sort={{ id: sort.id, desc: sort.order === 'desc' }}
			onSort={([next]) =>
				onSortChange(next && { id: next.id, order: next.desc ? 'desc' : 'asc' })
			}
			columns={columns}
			ids={sortable.map((column) => column.id)}
			defaultLabel={t('list-sort-default')}
		/>
	);
};

/** The toolbar's end slot: on a phone the Sort button comes first. */
export const DataTablePhoneToolbarEnd = <TData extends { id: string }>({
	phone,
	table,
	sort,
	onSortChange,
	children,
}: {
	phone: boolean;
	table: TanStackTable<TData>;
	sort: SortState;
	onSortChange: (next: SortState | undefined) => void;
	children: ReactNode;
}) =>
	phone ? (
		<>
			<DataTablePhoneSort
				table={table}
				sort={sort}
				onSortChange={onSortChange}
			/>
			{children}
		</>
	) : (
		children
	);
