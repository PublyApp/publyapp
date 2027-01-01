/**
 * @vitest-environment jsdom
 */
import { IconUsers } from '@tabler/icons-react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NO_NARROWING } from '~/components/list/list-narrowing';
import type { QueryDisplayQuery } from '~/components/query-display';
import { stubWindowWidth } from '~/test-helpers/stub-window-width';

import type { ColumnDef } from './column-type';
import { DataTable } from './data-table';
import type { DataTableProps } from './data-table';

const noop = () => undefined;

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { language: 'en' },
	}),
}));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

type Row = { id: string; name: string; email: string };
const rows: Row[] = [
	{ id: 'row-1', name: 'Alice', email: 'alice@example.com' },
	{ id: 'row-2', name: 'Bob', email: 'bob@example.com' },
];
const columns: ColumnDef<Row>[] = [
	{
		meta: { icon: IconUsers, width: 'fluid' },
		accessorKey: 'name',
		header: 'Name',
		cell: ({ getValue }) => String(getValue()),
	},
];

const props = (
	overrides: Partial<DataTableProps<Row>> = {},
): DataTableProps<Row> => ({
	testId: 'test-table',
	ariaLabel: 'Test table',
	columns,
	rows,
	query: {
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: false,
		error: null,
		data: rows,
		refetch: vi.fn<QueryDisplayQuery['refetch']>(),
	},
	narrowing: NO_NARROWING,
	sort: { id: 'name', order: 'asc' },
	onSortChange: noop,
	size: 20,
	onSizeChange: noop,
	pagination: {
		pageIndex: 0,
		hasPreviousPage: false,
		hasNextPage: true,
		isPaginationPending: false,
		onNextPage: noop,
		onPreviousPage: noop,
	},
	...overrides,
});

describe('DataTable phone cards', () => {
	beforeEach(() => stubWindowWidth(390));

	test('shows one card per row with its title, labelled figures and extra block', () => {
		render(
			<DataTable
				{...props({
					phoneCard: (row) => ({
						title: `${row.name} card`,
						sub: row.email,
						figures: [{ label: 'Joined', value: '3 May' }],
						extra: <p>{`extra ${row.id}`}</p>,
					}),
				})}
			/>,
		);

		expect(screen.getByText('Alice card')).toBeTruthy();
		expect(screen.getByText('Bob card')).toBeTruthy();
		expect(screen.getAllByText('Joined')).toHaveLength(2);
		expect(screen.getByText('extra row-2')).toBeTruthy();
		expect(screen.getByText('bob@example.com')).toBeTruthy();
	});

	test('a card with an open action is one link that opens its row', () => {
		const onOpen = vi.fn<() => void>();
		render(
			<DataTable
				{...props({
					phoneCard: (row) => ({
						title: row.name,
						open: { label: `Open ${row.name}`, onOpen },
					}),
				})}
			/>,
		);

		fireEvent.click(screen.getByRole('link', { name: 'Open Bob' }));
		expect(onOpen).toHaveBeenCalledTimes(1);
	});

	test('on a phone the cards replace the table, which is not in the page', () => {
		render(
			<DataTable {...props({ phoneCard: (row) => ({ title: row.id }) })} />,
		);

		expect(
			screen.getByTestId('test-table-card').hasAttribute('data-phone-cards'),
		).toBe(true);
		expect(screen.queryByRole('grid')).toBeNull();
		expect(screen.getByTestId('test-table-phone-cards')).toBeTruthy();
	});

	test('from md up the table is shown and the cards are not in the page', () => {
		stubWindowWidth(768);
		render(
			<DataTable {...props({ phoneCard: (row) => ({ title: row.id }) })} />,
		);

		expect(screen.getByRole('grid')).toBeTruthy();
		expect(screen.queryByTestId('test-table-phone-cards')).toBeNull();
		expect(
			screen.getByTestId('test-table-card').hasAttribute('data-phone-cards'),
		).toBe(false);
	});

	test('without phoneCard the table is unchanged: no cards, no marker', () => {
		render(<DataTable {...props()} />);

		expect(
			screen.getByTestId('test-table-card').hasAttribute('data-phone-cards'),
		).toBe(false);
		expect(screen.queryByTestId('test-table-phone-cards')).toBeNull();
	});

	test('the pager is rendered once, under the cards', () => {
		render(
			<DataTable {...props({ phoneCard: (row) => ({ title: row.id }) })} />,
		);

		const cards = screen.getByTestId('test-table-phone-cards');
		const footer = screen.getByTestId('test-table-footer');
		expect(screen.getAllByTestId('test-table-footer')).toHaveLength(1);
		expect(
			cards.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	test('the empty state is shown once and no card list is drawn', () => {
		render(
			<DataTable
				{...props({
					rows: [],
					query: { ...props().query, data: undefined },
					phoneCard: (row) => ({ title: row.id }),
				})}
			/>,
		);

		expect(screen.getAllByTestId('test-table-empty')).toHaveLength(1);
		expect(screen.queryByTestId('test-table-phone-cards')).toBeNull();
	});

	test('the Sort button offers the sortable columns and sends the pick to onSortChange', () => {
		const onSortChange = vi.fn<DataTableProps<Row>['onSortChange']>();
		render(
			<DataTable
				{...props({
					onSortChange,
					phoneCard: (row) => ({ title: row.id }),
				})}
			/>,
		);

		fireEvent.click(screen.getByRole('button', { name: 'list-sorted-by' }));
		fireEvent.click(
			screen.getByRole('button', { name: 'Name · list-sort-desc' }),
		);
		expect(onSortChange).toHaveBeenLastCalledWith({
			id: 'name',
			order: 'desc',
		});

		fireEvent.click(screen.getByRole('button', { name: 'list-sorted-by' }));
		fireEvent.click(screen.getByRole('button', { name: 'list-sort-default' }));
		expect(onSortChange).toHaveBeenLastCalledWith(undefined);
	});

	test('a sort that is no column of the table shows the plain Sort button, not a raw id', () => {
		render(
			<DataTable
				{...props({
					sort: { id: 'created_at', order: 'desc' },
					phoneCard: (row) => ({ title: row.id }),
				})}
			/>,
		);

		expect(screen.getByRole('button', { name: 'list-sort' })).toBeDefined();
		expect(screen.queryByRole('button', { name: 'list-sorted-by' })).toBeNull();
	});

	test('no Sort button when no column sorts, or from md up where the header sorts', () => {
		const { rerender } = render(
			<DataTable
				{...props({
					columns: [{ ...columns[0]!, enableSorting: false }],
					phoneCard: (row) => ({ title: row.id }),
				})}
			/>,
		);
		expect(screen.queryByRole('button', { name: 'list-sorted-by' })).toBeNull();

		stubWindowWidth(768);
		rerender(
			<DataTable {...props({ phoneCard: (row) => ({ title: row.id }) })} />,
		);
		expect(screen.queryByRole('button', { name: 'list-sorted-by' })).toBeNull();
	});

	test('a new page starts at the top: the list carries a top mark, cards or table', () => {
		const { container, rerender } = render(
			<DataTable {...props({ phoneCard: (row) => ({ title: row.id }) })} />,
		);
		expect(
			container.querySelector('[data-data-table] > span.h-0'),
		).not.toBeNull();

		rerender(<DataTable {...props()} />);
		expect(
			container.querySelector('[data-data-table] > span.h-0'),
		).not.toBeNull();
	});

	test('the pager is the pinned one, cards or table', () => {
		render(
			<DataTable {...props({ phoneCard: (row) => ({ title: row.id }) })} />,
		);

		expect(
			screen
				.getByTestId('test-table-footer')
				.parentElement?.hasAttribute('data-list-pager'),
		).toBe(true);
	});

	test('among other content (placement card) nothing pins to the page edge', () => {
		const { container } = render(<DataTable {...props()} placement="card" />);

		expect(container.querySelector('[data-list-page]')).toBeNull();
		expect(container.querySelector('[data-list-pager]')).toBeNull();
		expect(screen.getByTestId('test-table-footer')).toBeTruthy();
	});
});
