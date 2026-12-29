/**
 * @vitest-environment jsdom
 */
import { IconUsers } from '@tabler/icons-react';
import { IconBuilding } from '@tabler/icons-react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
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
			{
				meta: { icon: IconUsers, width: 'fluid' },
				id: 'name',
				header: 'Name',
				cell: ({ row }) => row.original.name,
			},
		]}
		rows={rows}
		query={query}
		narrowing={{ search: 'a', filterCount: 0, onClear: () => {} }}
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

const listPage = (
	state: State,
	overrides: Partial<ComponentProps<typeof ListPage<Row>>> = {},
) => (
	<ListPage<Row>
		pageIndex={state.pageIndex}
		emptyText="empty"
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
		{...overrides}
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

describe('a list page that filters and sorts its page in memory', () => {
	const TEAM: Row[] = [
		{ id: 'z', name: 'Zoe' },
		{ id: 'a', name: 'Adam' },
	];
	const columns = [
		{
			id: 'name',
			header: 'Name',
			icon: IconBuilding,
			width: 240,
			value: (row: Row) => row.name,
			cell: (row: Row) => <b data-testid="name">{row.name}</b>,
		},
	];
	const filters = [
		{
			key: 'letter',
			label: 'Letter',
			icon: IconBuilding,
			choices: ['z', 'a', 'x'].map((value) => ({ value, label: value })),
			valueOf: (row: Row) => row.id,
		},
	];
	const team = (
		query: typeof settled,
		letter: string[],
		sorting: { id: string; desc: boolean }[] = [],
	) =>
		listPage(
			{ query, rows: TEAM, pageIndex: 0 },
			{
				columns,
				filters,
				filtersValue: { letter },
				sorting,
				totals: () => new Map([['name', `total of ${letter.join() || 'all'}`]]),
			},
		);
	const names = () =>
		screen.getAllByTestId('name').map((name) => name.textContent);
	const expectNoClaim = () => {
		expect(screen.queryByTestId('list-range-label')).toBeNull();
		expect(screen.getByText('loading-page-n 1')).toBeTruthy();
	};

	test('a new filter keeps the rows it is about to replace', () => {
		const { rerender } = render(team(settled, []));

		rerender(team(previous, ['x']));

		expect(names()).toEqual(['Zoe', 'Adam']);
		expect(screen.queryByTestId('list-loading')).toBeNull();
		expect(
			screen.getAllByTestId('name')[0]?.closest('[aria-busy="true"]'),
		).not.toBeNull();
		expectNoClaim();
	});

	test('a new sort does not reshuffle them', () => {
		const { rerender } = render(team(settled, []));

		rerender(team(previous, [], [{ id: 'name', desc: false }]));
		expect(names()).toEqual(['Zoe', 'Adam']);

		rerender(team(settled, [], [{ id: 'name', desc: false }]));
		expect(names()).toEqual(['Adam', 'Zoe']);
	});

	test('the filter and the sort they were shown with stay applied', () => {
		const sorting = [{ id: 'name', desc: false }];
		const { rerender } = render(team(settled, ['a'], sorting));

		rerender(team(previous, [], sorting));

		expect(names()).toEqual(['Adam']);
	});

	test('the totals stay theirs, dimmed with them', () => {
		const { rerender } = render(team(settled, []));

		rerender(team(previous, ['x']));

		// The card dims the totals' table body (CSS), never the pinned box: it must stay opaque over the rows.
		const total = screen.getByText('total of all');
		const card = total.closest('[aria-busy="true"]');
		expect(card?.className).toContain('[&_[data-grid-foot]_tbody]:opacity-60');
		expect(card?.className).not.toContain('[&_[data-grid-foot]]:opacity');
		expect(screen.queryByText('total of x')).toBeNull();
	});

	test('no row was shown: a skeleton, and no range claimed under it', () => {
		const { rerender } = render(team(settled, ['x']));

		rerender(team(previous, []));

		expect(screen.getByTestId('list-loading')).toBeTruthy();
		expectNoClaim();
	});
});

describe('the export while the next page loads', () => {
	const newAction = { label: 'new', icon: IconBuilding, onSelect: noop };

	test.each([
		['alone', undefined],
		['beside a creation', newAction],
	])('%s, it says why it waits and exports nothing', async (_name, action) => {
		const onExport = vi.fn<() => void>();
		render(listPage(LOADING_PAGE_2, { onExport, newAction: action }));
		if (action) {
			// The phone's actions open from the floating button.
			await userEvent.click(screen.getByRole('button', { name: 'actions' }));
		}
		const controls = screen.getAllByRole('button', {
			name: 'list-export',
			description: 'list-export-wait',
		});
		expect(controls).toHaveLength(2);

		for (const control of controls) {
			expect(control.getAttribute('aria-disabled')).toBe('true');
			await userEvent.click(control);
		}
		await new Promise((resolve) => setTimeout(resolve, 200));

		expect(onExport).not.toHaveBeenCalled();
	});

	test('it works again on the right rows', async () => {
		const onExport = vi.fn<() => void>();
		const { rerender } = render(listPage(LOADING_PAGE_2, { onExport }));

		rerender(listPage(PAGE_1, { onExport }));
		for (const control of screen.getAllByRole('button', {
			name: 'list-export',
		})) {
			expect(control.title).toBe('');
			await userEvent.click(control);
		}

		expect(onExport).toHaveBeenCalledTimes(2);
	});
});
