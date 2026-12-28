/**
 * @vitest-environment jsdom
 */
import { IconUsers } from '@tabler/icons-react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NO_NARROWING } from '~/components/list/list-narrowing';
import type { QueryDisplayQuery } from '~/components/query-display';
import { stubWindowWidth } from '~/test-helpers/stub-window-width';

import type { ColumnDef } from './column-type';
import { DataTable } from './data-table';
import { useRowSelection } from './use-row-selection';

const noop = () => undefined;

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { name?: string }) =>
			options?.name ? `${key}:${options.name}` : key,
		i18n: { language: 'en' },
	}),
}));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

type Row = { id: string; name: string };
const rows: Row[] = [
	{ id: 'row-1', name: 'Alice' },
	{ id: 'row-2', name: 'Bob' },
];
const columns: ColumnDef<Row>[] = [
	{
		meta: { icon: IconUsers, width: 'fluid' },
		accessorKey: 'name',
		header: 'Name',
		cell: ({ getValue }) => String(getValue()),
	},
];

const Table = ({ onOpen }: { onOpen: (id: string) => void }) => {
	const selection = useRowSelection(rows.map((row) => row.id));
	return (
		<>
			<p data-testid="selected-count">{selection.selectedCount}</p>
			<DataTable<Row>
				testId="t"
				ariaLabel="Test"
				columns={columns}
				rows={rows}
				query={
					{
						isPending: false,
						isLoading: false,
						isFetching: false,
						isError: false,
						error: null,
						data: rows,
						refetch: vi.fn<QueryDisplayQuery['refetch']>(),
					} satisfies QueryDisplayQuery
				}
				narrowing={NO_NARROWING}
				sort={{ id: 'name', order: 'asc' }}
				onSortChange={noop}
				size={20}
				onSizeChange={noop}
				pagination={{
					pageIndex: 0,
					hasPreviousPage: false,
					hasNextPage: false,
					isPaginationPending: false,
					onNextPage: noop,
					onPreviousPage: noop,
				}}
				selection={selection}
				getRowLabel={(row) => row.name}
				phoneCard={(row) => ({
					title: row.name,
					open: { label: `open ${row.name}`, onOpen: () => onOpen(row.id) },
					actions: (
						<>
							<button type="button" aria-label={`menu ${row.name}`}>
								...
							</button>
							{createPortal(
								<button type="button">{`item ${row.name}`}</button>,
								document.body,
							)}
						</>
					),
				})}
			/>
		</>
	);
};

describe('DataTable phone cards: selection and actions', () => {
	beforeEach(() => stubWindowWidth(390));

	test('every card has a selection box named after its row, and ticking it selects the row', () => {
		render(<Table onOpen={noop} />);

		fireEvent.click(
			screen.getByRole('checkbox', { name: 'select-row-named:Bob' }),
		);

		expect(screen.getByTestId('selected-count').textContent).toBe('1');
		expect(
			screen
				.getByRole('checkbox', { name: 'select-row-named:Bob' })
				.getAttribute('aria-checked'),
		).toBe('true');
		expect(
			screen
				.getByRole('checkbox', { name: 'select-row-named:Alice' })
				.getAttribute('aria-checked'),
		).toBe('false');
	});

	test('ticking a second box keeps the first, and unticking drops only that one', () => {
		render(<Table onOpen={noop} />);

		fireEvent.click(
			screen.getByRole('checkbox', { name: 'select-row-named:Alice' }),
		);
		fireEvent.click(
			screen.getByRole('checkbox', { name: 'select-row-named:Bob' }),
		);
		expect(screen.getByTestId('selected-count').textContent).toBe('2');

		fireEvent.click(
			screen.getByRole('checkbox', { name: 'select-row-named:Alice' }),
		);
		expect(screen.getByTestId('selected-count').textContent).toBe('1');
	});

	test('the row menu is on its card, and a tap on it or on the box does not open the row', () => {
		const onOpen = vi.fn<(id: string) => void>();
		render(<Table onOpen={onOpen} />);

		fireEvent.click(screen.getByRole('button', { name: 'menu Alice' }));
		fireEvent.click(
			screen.getByRole('checkbox', { name: 'select-row-named:Alice' }),
		);
		fireEvent.click(screen.getByRole('button', { name: 'item Alice' }));
		expect(onOpen).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('link', { name: 'open Alice' }));
		expect(onOpen).toHaveBeenCalledWith('row-1');
	});

	test('ticking a card locks the sort button, as it locks the header sort', () => {
		render(<Table onOpen={noop} />);
		const sortButton = () => screen.getByRole('button', { name: /list-sort/ });
		expect((sortButton() as HTMLButtonElement).disabled).toBe(false);

		fireEvent.click(
			screen.getByRole('checkbox', { name: 'select-row-named:Alice' }),
		);
		expect((sortButton() as HTMLButtonElement).disabled).toBe(true);
	});
});
