/**
 * @vitest-environment jsdom
 */
import { IconBuilding } from '@tabler/icons-react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { HistoryPage } from '~/components/history/history-page';
import { ListPage } from '~/components/list/list-page';
import { fakeQuery } from '~/test-helpers/fake-query';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) =>
			options ? `${key} ${Object.values(options).join(' ')}` : key,
		i18n: { exists: () => true, language: 'fr' },
	}),
}));

import { DataTable, DataTableCursorFooter } from './data-table';

afterEach(cleanup);

type Row = { id: string; name: string };
const ROWS: Row[] = [{ id: 'a', name: 'Acme' }];
const noop = () => undefined;
const settled = fakeQuery({ data: ROWS });
/** Paused, not fetching: offline, the screens' own `isFetching` says « idle ». */
const previous = fakeQuery({ data: ROWS, isPlaceholderData: true });
const failed = fakeQuery({
	isError: true,
	error: new Error('refused'),
	isPlaceholderData: false,
});

const pager = (pageIndex: number) => ({
	pageIndex,
	hasPreviousPage: true,
	hasNextPage: true,
	isPaginationPending: false,
	onNextPage: noop,
	onPreviousPage: noop,
});

type State = { query: typeof settled; rows: Row[]; pageIndex: number };

const table = ({ query, rows, pageIndex }: State) => (
	<DataTable<Row>
		testId="list"
		ariaLabel="Organisations"
		columns={[
			{ id: 'name', header: 'Name', cell: ({ row }) => row.original.name },
		]}
		rows={rows}
		query={query}
		hasActiveSearch
		pagination={pager(pageIndex)}
		sort={{ id: 'name', order: 'asc' }}
		onSortChange={noop}
		size={20}
		onSizeChange={noop}
		selection={{
			rowSelection: {},
			selectedKeys: new Set(),
			selectedCount: 0,
			isSelectionMode: false,
			onSelectionChange: noop,
			clearSelection: noop,
		}}
	/>
);

const footer = ({ rows, pageIndex }: State) =>
	rows.length > 0 ? (
		<DataTableCursorFooter
			testId="list"
			size={20}
			onSizeChange={noop}
			pageRowCount={rows.length}
			{...pager(pageIndex)}
		/>
	) : null;

const listPage = (state: State) => (
	<ListPage<Row>
		testId="list"
		ariaLabel="Organisations"
		title="Organisations"
		rows={state.rows}
		columns={[
			{
				id: 'name',
				header: 'Name',
				icon: IconBuilding,
				width: 240,
				cell: (row) => row.name,
			},
		]}
		defaultColumns={['name']}
		lockedColumn="name"
		sorting={[]}
		onSortingChange={noop}
		q="ac"
		onSearch={noop}
		filters={[]}
		filtersValue={{}}
		onFiltersChange={noop}
		totals={() => new Map()}
		onOpen={noop}
		openLabel={(row) => `open ${row.name}`}
		mobileCard={(row) => ({ title: `card ${row.name}` })}
		selection={{
			selectedIds: new Set(['a']),
			onToggle: noop,
			onToggleAll: noop,
		}}
		bulkBar={<button type="button">bulk action</button>}
		query={state.query}
		footer={footer(state)}
	/>
);

const history = (state: State) => (
	<HistoryPage
		testId="list"
		title="History"
		events={state.rows.map((row) => ({
			id: row.id,
			at: new Date(),
			actorName: row.name,
			userId: null,
			action: 'tenant.suspended',
			ipAddress: null,
			targetId: null,
		}))}
		totalCount={1}
		locale="fr"
		onOpen={noop}
		openLabel={(event) => `open ${event.id}`}
		emptyTitle="nothing yet"
		emptyText=""
		query={state.query}
		pager={footer(state)}
	/>
);

const SURFACES = [
	['DataTable', table, 'Acme'],
	['ListPage', listPage, 'Acme'],
	['HistoryPage', history, 'Acme'],
] as const;

const PAGE_1: State = { query: settled, rows: ROWS, pageIndex: 0 };
const LOADING_PAGE_2: State = { query: previous, rows: ROWS, pageIndex: 1 };

describe.each(SURFACES)('%s while the next page loads', (_name, view, row) => {
	test('keeps the rows, busy and out of reach, without a skeleton', () => {
		const { container } = render(view(LOADING_PAGE_2));

		const kept = screen.getByText(row);
		expect(kept.closest('[aria-busy="true"]')).not.toBeNull();
		expect(kept.closest('[inert]')).not.toBeNull();
		expect(container.querySelector('.animate-pulse')).toBeNull();
		expect(screen.queryByTestId('list-loading')).toBeNull();
	});

	test('the pager says which page is loading and claims no range for it', () => {
		render(view(LOADING_PAGE_2));

		const bar = within(screen.getByTestId('list-footer'));
		expect(bar.getByText('loading-page-n 2')).toBeTruthy();
		expect(bar.queryByTestId('list-range-label')).toBeNull();
		expect(bar.queryByTestId('list-page-label')).toBeNull();
		expect(bar.getByTestId('list-next-page')).toHaveProperty('disabled', true);
		expect(bar.getByTestId('list-prev-page')).toHaveProperty('disabled', true);
	});

	test('a screen reader hears the change once, when the rows are there', () => {
		const { rerender, container } = render(view(PAGE_1));
		const live = container.querySelector('[aria-live="polite"]');
		expect(live?.textContent).toBe('page-n 1range-of-counted 1 1 1');

		rerender(view(LOADING_PAGE_2));
		expect(live?.isConnected).toBe(true);
		expect(live?.textContent).toBe('');

		rerender(view({ ...PAGE_1, pageIndex: 1 }));
		expect(live?.textContent).toBe('page-n 2range-of-counted 1 21 21');
		expect(container.querySelector('[aria-busy="true"]')).toBeNull();
		expect(container.querySelector('[inert]')).toBeNull();
	});

	test('an empty previous page is not shown as the answer', () => {
		render(view({ ...LOADING_PAGE_2, rows: [] }));

		expect(screen.getByTestId('list-loading')).toBeTruthy();
		expect(screen.queryByTestId('list-no-match')).toBeNull();
		expect(screen.queryByText('nothing yet')).toBeNull();
	});

	test('a failed page shows its error and no row', () => {
		render(view({ query: failed, rows: [], pageIndex: 1 }));

		expect(screen.getByTestId('list-error')).toBeTruthy();
		expect(screen.queryByText(row)).toBeNull();
	});
});

describe('selection while the next page loads', () => {
	test('« select all » cannot take the previous rows', () => {
		render(table(LOADING_PAGE_2));

		expect(
			screen
				.getByRole('checkbox', { name: 'select-all-rows' })
				.getAttribute('aria-disabled'),
		).toBe('true');
	});

	test('a list page hides its bulk bar until the rows are the right ones', () => {
		const { rerender } = render(listPage(PAGE_1));
		expect(screen.getByText('bulk action')).toBeTruthy();

		rerender(listPage(LOADING_PAGE_2));

		expect(screen.queryByText('bulk action')).toBeNull();
		expect(
			screen
				.getByRole('checkbox', { name: 'list-select-all' })
				.getAttribute('aria-disabled'),
		).toBe('true');
	});
});

test('the history prints no total while its events are the previous ones', () => {
	render(history(LOADING_PAGE_2));

	expect(screen.getByTestId('list-count').textContent).toContain(
		'history-events-unknown',
	);
});
