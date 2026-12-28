/**
 * @vitest-environment jsdom
 */
import { IconUsers } from '@tabler/icons-react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NO_NARROWING } from '~/components/list/list-narrowing';
import type { QueryDisplayQuery } from '~/components/query-display';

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

/** The window is at `width` px: only the `min-width` queries it satisfies match. */
const stubWindowWidth = (width: number) =>
	vi.stubGlobal('matchMedia', (query: string) => {
		const min = /min-width:\s*(\d+)px/.exec(query);
		return {
			matches: min ? width >= Number(min[1]) : false,
			media: query,
			addEventListener: noop,
			removeEventListener: noop,
		};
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
});
