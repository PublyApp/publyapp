import { IconUsers } from '@tabler/icons-react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
/**
 * @vitest-environment jsdom
 */
import { NO_NARROWING } from '~/components/list/list-narrowing';
import type { QueryDisplayQuery } from '~/components/query-display';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import type { ColumnDef } from './column-type';
import type { DataTableProps } from './data-table';
import { DataTable } from './data-table';
import { SELECTION_LOCKED_TITLE_KEY } from './data-table-chrome';
import { DataTableStates } from './data-table-states';
import type { UseRowSelectionResult } from './use-row-selection';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			const labels: TestLabelMap = {
				'list-unavailable-title': 'List unavailable',
				'list-error-default-description':
					'There was a problem loading this list.',
				retry: 'Retry',
				'common:retry': 'Retry',
				'go-to-home': 'Back to home',
				'common:go-to-home': 'Back to home',
				'list-empty-title': 'Nothing here — yet',
				'list-empty-default-description':
					'No records yet. Create one to get started.',
				'list-no-match-title': 'No matches for that search',
				'list-no-match-search': 'Nothing matches your search.',
				'no-access-title': 'Access denied',
				'error-500-title': 'Unable to load',
				'select-row-named': 'Select {{name}}',
			};

			let text = labels[key] ?? key;
			if (!options) {
				return text;
			}

			// Interpolates like real i18next — without this, `select-row-named`
			// always resolves to the same literal string regardless of `name`,
			// so a `getRowLabel` regression (e.g. always returning `row.id`)
			// could not fail the a11y-label test below (r3-tests-F8).
			for (const [optionKey, value] of Object.entries(options)) {
				text = text.replaceAll(`{{${optionKey}}}`, String(value));
			}
			return text;
		},
		i18n: { language: 'en' },
	}),
}));

afterEach(cleanup);

const noop = () => undefined;

type TestRow = { id: string; name: string };
const columns: ColumnDef<TestRow>[] = [
	{
		meta: { icon: IconUsers, width: 'fluid' },
		accessorKey: 'name',
		header: 'Name',
		cell: ({ getValue }) => String(getValue()),
	},
];

const rows: TestRow[] = [
	{ id: 'row-1', name: 'Alice' },
	{ id: 'row-2', name: 'Bob' },
];

/**
 * DataTable derives its responsive breakpoints from `window.matchMedia`
 * (r3-shell-F7), not from raw `window.innerWidth` + a `resize` listener —
 * `vitest.setup.ts`'s jsdom `matchMedia` polyfill is driven off
 * `window.innerWidth` and only fires `change` for a query whose `matches`
 * actually flipped, so the existing innerWidth+resize pattern below still
 * exercises it faithfully (and proves the "only re-render on an actual
 * crossing" fix for real, not via an approximation).
 */
const installViewportWidthControl = () => {
	const originalInnerWidth = window.innerWidth;

	return {
		setViewportWidth: (width: number): void => {
			Object.defineProperty(window, 'innerWidth', {
				writable: true,
				configurable: true,
				value: width,
			});
			fireEvent(window, new Event('resize'));
		},
		restore: (): void => {
			Object.defineProperty(window, 'innerWidth', {
				writable: true,
				configurable: true,
				value: originalInnerWidth,
			});
		},
	};
};

const createSelection = (
	rowSelection: Record<string, boolean>,
): UseRowSelectionResult => ({
	rowSelection,
	selectedKeys: new Set(
		Object.entries(rowSelection)
			.filter(([, checked]) => checked)
			.map(([id]) => id),
	),
	selectedCount: Object.values(rowSelection).filter(Boolean).length,
	isSelectionMode: Object.values(rowSelection).some(Boolean),
	onSelectionChange: vi.fn<UseRowSelectionResult['onSelectionChange']>(),
	clearSelection: noop,
});

const baseProps = {
	testId: 'test-table',
	ariaLabel: 'Test table',
	columns,
	rows: [],
	query: {
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: true,
		error: null,
		data: undefined,
		refetch: vi.fn<QueryDisplayQuery['refetch']>(),
	},
	narrowing: NO_NARROWING,
	sort: { id: 'name', order: 'asc' } as const,
	onSortChange: noop,
	size: 20,
	onSizeChange: noop,
	pagination: {
		pageIndex: 0,
		hasPreviousPage: false,
		hasNextPage: false,
		isPaginationPending: false,
		onNextPage: noop,
		onPreviousPage: noop,
	},
	searchDraft: '',
	onSearchDraftChange: noop,
};

// users-auth-r6-F2: a list backed by an API with no search contract must not
// render a search box that silently filters nothing — omitting BOTH
// searchDraft/onSearchDraftChange hides the control entirely; a list that
// does have real search keeps rendering it exactly as before.
describe('DataTable search box (users-auth-r6-F2)', () => {
	afterEach(() => {
		cleanup();
	});

	test('renders the search input when searchDraft/onSearchDraftChange are provided', () => {
		render(<DataTable {...baseProps} />);

		expect(screen.getByTestId('test-table-search')).toBeTruthy();
	});

	test('omits the search input entirely when searchDraft/onSearchDraftChange are both omitted', () => {
		const {
			searchDraft: _searchDraft,
			onSearchDraftChange: _onChange,
			...propsWithoutSearch
		} = baseProps;

		render(<DataTable {...propsWithoutSearch} />);

		expect(screen.queryByTestId('test-table-search')).toBeNull();
	});
});

describe('DataTable errorContent', () => {
	test('renders default fallback message when no errorContent is provided', () => {
		render(<DataTable {...baseProps} />);
		expect(
			screen.getByText('There was a problem loading this list.'),
		).toBeTruthy();
	});

	test('uses string errorContent as the error description', () => {
		render(
			<DataTable
				{...baseProps}
				errorContent="Unable to load tenants right now."
			/>,
		);
		expect(screen.getByText('Unable to load tenants right now.')).toBeTruthy();
		expect(screen.getByText('Retry')).toBeTruthy();
	});

	test('renders ReactNode errorContent alongside the Retry button', () => {
		render(
			<DataTable
				{...baseProps}
				errorContent={
					<p data-testid="custom-error">
						You do not have permission to view this list.
					</p>
				}
			/>,
		);
		expect(
			screen.getByText('You do not have permission to view this list.'),
		).toBeTruthy();
		expect(screen.getByTestId('custom-error')).toBeTruthy();
		expect(screen.getByText('Retry')).toBeTruthy();
	});

	test('default description is hidden when ReactNode errorContent is provided', () => {
		render(
			<DataTable
				{...baseProps}
				errorContent={<span>Custom error node</span>}
			/>,
		);
		expect(screen.getByText('Custom error node')).toBeTruthy();
		expect(
			screen.queryByText('There was a problem loading this list.'),
		).toBeNull();
		expect(screen.getByText('Retry')).toBeTruthy();
	});
});

describe('DataTable state rendering', () => {
	test('renders loading placeholders in pending state', () => {
		render(
			<DataTable
				{...baseProps}
				rows={rows}
				query={{
					...baseProps.query,
					isPending: true,
					isError: false,
				}}
			/>,
		);
		expect(screen.getByTestId('test-table-loading')).toBeTruthy();
		expect(
			screen.getByTestId('test-table-loading').getAttribute('class'),
		).toContain('publy-table-skeleton');
		expect(screen.getByTestId('test-table-search').className).toContain(
			'publy-data-table-search-input',
		);
		expect(screen.getAllByTestId('test-table-loading').length).toBe(1);
	});

	test('renders empty and no-match states with dedicated test ids', () => {
		const { unmount } = render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isPending: false,
					isError: false,
				}}
				rows={[]}
			/>,
		);
		expect(screen.getByTestId('test-table-empty')).toBeTruthy();
		unmount();

		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isPending: false,
					isError: false,
				}}
				narrowing={{ search: 'acme', filterCount: 0, onClear: noop }}
				rows={[]}
			/>,
		);
		expect(screen.getByTestId('test-table-no-match')).toBeTruthy();
	});

	test('supports a custom empty icon, title, and extra actions alongside the description', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isPending: false,
					isError: false,
				}}
				rows={[]}
				emptyIcon={IconUsers}
				emptyTitle="No members yet"
				emptyContent="Invite people to give them access."
				emptyActions={<button type="button">Invite people</button>}
			/>,
		);

		expect(screen.getByText('No members yet')).toBeTruthy();
		expect(screen.getByText('Invite people to give them access.')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Invite people' })).toBeTruthy();
		expect(
			screen
				.getByTestId('test-table-empty')
				.querySelector('svg.tabler-icon-users'),
		).toBeTruthy();
	});

	test('a no-result names its cause and Clear runs the list clear once', () => {
		const onClear = vi.fn<() => void>();
		render(
			<DataTable
				{...baseProps}
				query={{ ...baseProps.query, isPending: false, isError: false }}
				narrowing={{ search: 'acme', filterCount: 1, onClear }}
				rows={[]}
			/>,
		);

		expect(screen.getByText('list-no-match-both')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'clear' }));
		expect(onClear).toHaveBeenCalledOnce();
	});

	test('filters alone name the filters; no narrowing says nothing yet', () => {
		const query = { ...baseProps.query, isPending: false, isError: false };
		const { rerender } = render(
			<DataTable
				{...baseProps}
				query={query}
				narrowing={{ search: '', filterCount: 2, onClear: noop }}
				rows={[]}
			/>,
		);
		expect(screen.getByText('list-no-match-filters')).toBeTruthy();
		rerender(
			<DataTable
				{...baseProps}
				query={query}
				narrowing={NO_NARROWING}
				rows={[]}
			/>,
		);
		expect(screen.getByTestId('test-table-empty')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'clear' })).toBeNull();
	});

	test('supports explicit row height variants', () => {
		render(
			<DataTable
				{...baseProps}
				rows={rows}
				query={{ ...baseProps.query, isError: false }}
				rowHeight={56}
			/>,
		);
		expect(
			screen.getByTestId('test-table-rows').querySelector('tr')?.className,
		).toContain('h-14');
	});

	test('supports h52 row height variant', () => {
		render(
			<DataTable
				{...baseProps}
				rows={rows}
				query={{ ...baseProps.query, isError: false }}
				rowHeight={52}
			/>,
		);
		expect(
			screen.getByTestId('test-table-rows').querySelector('tr')?.className,
		).toContain('h-13');
	});

	test('maps compact density to the compact row height', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
				density="compact"
			/>,
		);
		expect(
			screen.getByTestId('test-table-rows').querySelector('tr')?.className,
		).toContain('h-12');
	});

	test('renders rows in the table body state', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
			/>,
		);

		expect(screen.getByTestId('test-table-rows')).toBeTruthy();
		expect(
			screen
				.getByTestId('test-table-rows')
				.querySelectorAll('tr[data-slot="table-row"]'),
		).toHaveLength(rows.length);
		expect(screen.getByText('Alice')).toBeTruthy();
		expect(screen.getByText('Bob')).toBeTruthy();
	});

	// #2341: the state ladder now lives in `QueryDisplay`; these pin the DOM
	// each branch must still produce, including the held-rows refetch failure.
	test('keeps the rows already on screen when a background refetch fails', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: true,
					error: Object.assign(new Error('Service Unavailable'), {
						status: 503,
					}),
				}}
				rows={rows}
			/>,
		);

		expect(screen.getByTestId('test-table-rows')).toBeTruthy();
		expect(screen.getByText('Alice')).toBeTruthy();
		expect(screen.queryByTestId('test-table-error')).toBeNull();
		expect(screen.getByTestId('test-table-card')).toBeTruthy();
	});

	test('a first-load failure still shows the error body and its retry', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: true,
					error: Object.assign(new Error('Trace id: abc'), { status: 500 }),
				}}
				rows={[]}
			/>,
		);

		expect(screen.getByTestId('test-table-error')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
		expect(screen.queryByTestId('test-table-card')).toBeNull();
	});

	test('requests sort changes when clicking a sortable header', () => {
		const onSortChange =
			vi.fn<DataTableProps<{ id: string }>['onSortChange']>();
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
				onSortChange={onSortChange}
				sort={{ id: 'name', order: 'asc' }}
			/>,
		);

		fireEvent.click(
			screen
				.getByRole('columnheader', { name: 'Name' })
				.querySelector('button')!,
		);
		expect(onSortChange).toHaveBeenCalledWith({
			id: 'name',
			order: 'desc',
		});
	});

	test('renders a colgroup with a fixed width per column and a fluid column for width-less meta', () => {
		const widthColumns: ColumnDef<TestRow>[] = [
			{
				id: 'name',
				accessorKey: 'name',
				header: 'Name',
				meta: { icon: IconUsers, width: 200 },
				cell: ({ getValue }) => String(getValue()),
			},
			{
				meta: { icon: IconUsers, width: 'fluid' },
				id: 'bio',
				accessorKey: 'name',
				header: 'Bio',
				cell: ({ getValue }) => String(getValue()),
			},
		];

		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				columns={widthColumns}
				rows={rows}
				selection={createSelection({})}
			/>,
		);

		const cols = screen
			.getByTestId('test-table-rows')
			.querySelectorAll('colgroup col');

		// The selection box sits in the first cell: no column of its own.
		expect(cols).toHaveLength(2);
		expect((cols[0] as HTMLElement).style.width).toBe('200px');
		expect((cols[1] as HTMLElement).style.width).toBe('');
		// 200 fixed + the library's 160 floor for the fluid column.
		expect(
			(
				screen
					.getByTestId('test-table-rows')
					.querySelector('table') as HTMLElement
			).style.minWidth,
		).toBe('360px');
	});

	test('draws the icon component of a column before its header label, hidden from readers', () => {
		const iconColumns: ColumnDef<TestRow>[] = [
			{
				id: 'name',
				accessorKey: 'name',
				header: 'Name',
				meta: { icon: IconUsers, width: 'fluid' },
				cell: ({ getValue }) => String(getValue()),
			},
		];

		render(
			<DataTable
				{...baseProps}
				query={{ ...baseProps.query, isError: false }}
				columns={iconColumns}
				rows={rows}
				selection={createSelection({})}
			/>,
		);

		const header = screen.getByRole('columnheader', { name: /Name/ });
		const icon = header.querySelector('svg.tabler-icon-users');
		expect(icon).not.toBeNull();
		// Drawn before the label, and it adds nothing to the header's name.
		expect(header.textContent).toBe('Name');
	});

	describe('DataTable hideBelow column visibility', () => {
		let viewportWidthControl: ReturnType<typeof installViewportWidthControl>;

		beforeEach(() => {
			viewportWidthControl = installViewportWidthControl();
		});

		afterEach(() => {
			viewportWidthControl.restore();
		});

		const setViewportWidth = (width: number): void => {
			viewportWidthControl.setViewportWidth(width);
		};

		const responsiveColumns: ColumnDef<TestRow>[] = [
			{
				meta: { icon: IconUsers, width: 'fluid' },
				id: 'name',
				accessorKey: 'name',
				header: 'Name',
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'bio',
				accessorKey: 'name',
				header: 'Bio',
				meta: { icon: IconUsers, width: 150, hideBelow: 768 },
				cell: ({ getValue }) => String(getValue()),
			},
		];

		test('removes a hideBelow column (header, cells, and colgroup col) below its breakpoint, and restores it above', () => {
			setViewportWidth(390);

			render(
				<DataTable
					{...baseProps}
					query={{
						...baseProps.query,
						isError: false,
					}}
					columns={responsiveColumns}
					rows={rows}
				/>,
			);

			expect(screen.queryByRole('columnheader', { name: 'Bio' })).toBeNull();
			expect(
				screen.getByTestId('test-table-rows').querySelectorAll('colgroup col'),
			).toHaveLength(1);

			setViewportWidth(1024);

			expect(screen.getByRole('columnheader', { name: 'Bio' })).toBeTruthy();
			expect(
				screen.getByTestId('test-table-rows').querySelectorAll('colgroup col'),
			).toHaveLength(2);
		});

		test('does not re-render on an intermediate resize tick that crosses no breakpoint (r3-shell-F7)', () => {
			let renderCount = 0;
			const countingColumns: ColumnDef<TestRow>[] = [
				{
					meta: { icon: IconUsers, width: 'fluid' },
					id: 'name',
					accessorKey: 'name',
					header: 'Name',
					cell: ({ getValue }) => {
						renderCount += 1;
						return String(getValue());
					},
				},
				{
					id: 'bio',
					accessorKey: 'name',
					header: 'Bio',
					meta: { icon: IconUsers, width: 150, hideBelow: 768 },
					cell: ({ getValue }) => String(getValue()),
				},
			];

			setViewportWidth(1024);
			render(
				<DataTable
					{...baseProps}
					query={{
						...baseProps.query,
						isError: false,
					}}
					columns={countingColumns}
					rows={rows}
				/>,
			);

			const renderCountAfterMount = renderCount;

			// Neither tick crosses the 768px breakpoint — a raw
			// window.innerWidth+resize subscription (the pre-fix
			// implementation) would still snapshot a new number on every one
			// of these and re-render the whole table; the matchMedia-based
			// subscription must not.
			setViewportWidth(900);
			setViewportWidth(1200);
			setViewportWidth(1024);

			expect(renderCount).toBe(renderCountAfterMount);
		});
	});

	describe('DataTable pinWidthAbove column width', () => {
		let viewportWidthControl: ReturnType<typeof installViewportWidthControl>;

		beforeEach(() => {
			viewportWidthControl = installViewportWidthControl();
		});

		afterEach(() => {
			viewportWidthControl.restore();
		});

		const setViewportWidth = (width: number): void => {
			viewportWidthControl.setViewportWidth(width);
		};

		const pinnedColumns: ColumnDef<TestRow>[] = [
			{
				id: 'name',
				accessorKey: 'name',
				header: 'Name',
				meta: { icon: IconUsers, width: 200, pinWidthAbove: 768 },
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'status',
				accessorKey: 'name',
				header: 'Status',
				meta: { icon: IconUsers, width: 122 },
				cell: ({ getValue }) => String(getValue()),
			},
		];

		test('keeps a pinWidthAbove column at its fixed width at/above the breakpoint, and lets it flex below it', () => {
			setViewportWidth(1024);

			render(
				<DataTable
					{...baseProps}
					query={{
						...baseProps.query,
						isError: false,
					}}
					columns={pinnedColumns}
					rows={rows}
				/>,
			);

			const desktopCol = screen
				.getByTestId('test-table-rows')
				.querySelectorAll('colgroup col')[0] as HTMLElement;
			expect(desktopCol.style.width).toBe('200px');

			setViewportWidth(390);

			const mobileCol = screen
				.getByTestId('test-table-rows')
				.querySelectorAll('colgroup col')[0] as HTMLElement;
			expect(mobileCol.style.width).toBe('');
		});
	});

	describe('DataTable P3 grid contract (ratified desktop track widths)', () => {
		let viewportWidthControl: ReturnType<typeof installViewportWidthControl>;

		beforeEach(() => {
			viewportWidthControl = installViewportWidthControl();
		});

		afterEach(() => {
			viewportWidthControl.restore();
		});

		const setViewportWidth = (width: number): void => {
			viewportWidthControl.setViewportWidth(width);
		};

		// SPEC 2g grid: 40 / 240 / 1fr / 104 / 140 / 120 / 40 — mirrors the
		// staff roles P3 column shape (selection/name/description/members/
		// permissions/updated/actions), which has regressed the desktop track
		// widths twice on this branch (f681b0bd, then a dropped-column variant
		// of the same defect). Pinning the computed <col> widths here catches
		// that regression class in vitest instead of only in docker e2e.
		const p3GridColumns: ColumnDef<TestRow>[] = [
			{
				id: 'name',
				accessorKey: 'name',
				header: 'Role',
				meta: { icon: IconUsers, width: 240, pinWidthAbove: 768 },
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'description',
				accessorKey: 'name',
				header: 'Description',
				meta: { icon: IconUsers, width: 'fluid', hideBelow: 768 },
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'members',
				accessorKey: 'name',
				header: 'Members',
				meta: { icon: IconUsers, width: 104, hideBelow: 768 },
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'permissions',
				accessorKey: 'name',
				header: 'Permissions',
				meta: { icon: IconUsers, width: 140, hideBelow: 768 },
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'updated',
				accessorKey: 'name',
				header: 'Updated',
				meta: { icon: IconUsers, width: 120, hideBelow: 768 },
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'actions',
				accessorKey: 'name',
				header: 'Actions',
				meta: { icon: IconUsers, width: 40, align: 'center' },
				cell: ({ getValue }) => String(getValue()),
			},
		];

		test('computes the exact 240/1fr/104/140/120/40 track widths at desktop viewport', () => {
			setViewportWidth(1440);

			render(
				<DataTable
					{...baseProps}
					query={{
						...baseProps.query,
						isError: false,
					}}
					columns={p3GridColumns}
					rows={rows}
					selection={createSelection({})}
				/>,
			);

			const cols = screen
				.getByTestId('test-table-rows')
				.querySelectorAll('colgroup col');

			expect(
				Array.from(cols).map((col) => (col as HTMLElement).style.width),
			).toEqual([
				// The selection box rides in the name cell: no column of its own.
				'240px', // name
				'', // description (fluid)
				'104px', // members
				'140px', // permissions
				'120px', // updated
				'40px', // actions
			]);
		});
	});

	test('locks controls when row selection mode is active', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
				onSortChange={vi.fn<DataTableProps<{ id: string }>['onSortChange']>()}
				selection={createSelection({ 'row-1': true })}
			/>,
		);

		expect(
			(screen.getByTestId('test-table-search') as HTMLInputElement).disabled,
		).toBe(true);
		expect(
			(screen.getByTestId('test-table-prev-page') as HTMLButtonElement)
				.disabled,
		).toBe(true);
		expect(
			(screen.getByTestId('test-table-next-page') as HTMLButtonElement)
				.disabled,
		).toBe(true);
		// No header sorts while rows are ticked: the lock reason is on the words.
		const header = screen.getByRole('columnheader', { name: /Name/ });
		expect(
			header
				.querySelector('button:not([role="checkbox"])')
				?.hasAttribute('disabled'),
		).toBe(true);
		expect(header.querySelector('[title]')?.getAttribute('title')).toBe(
			SELECTION_LOCKED_TITLE_KEY,
		);
	});

	test('meta.align:center centres a 40px menu column on its own padding', () => {
		const alignedColumns: ColumnDef<TestRow>[] = [
			{
				meta: { icon: IconUsers, width: 'fluid' },
				id: 'name',
				accessorKey: 'name',
				header: 'Name',
				cell: ({ getValue }) => String(getValue()),
			},
			{
				id: 'actions',
				header: () => <span>Actions</span>,
				meta: { icon: IconUsers, width: 40, align: 'center' },
				cell: () => <button type="button">…</button>,
			},
		];

		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				columns={alignedColumns}
				rows={rows}
			/>,
		);

		const cells = [
			...screen
				.getByTestId('test-table-rows')
				.querySelectorAll('td[data-slot="table-cell"]'),
		];
		const actionCells = cells.filter((cell) => cell.querySelector('button'));
		expect(actionCells).toHaveLength(rows.length);
		for (const cell of actionCells) {
			expect(cell.className).toContain('px-1.5');
		}
		for (const cell of cells.filter((c) => !c.querySelector('button'))) {
			expect(cell.className).not.toContain('px-1.5');
		}
	});
	test('routes the rows-per-page label and aria-label through t()', () => {
		render(
			<DataTable
				{...baseProps}
				rows={rows}
				query={{ ...baseProps.query, isError: false }}
			/>,
		);

		expect(screen.getByText('rows-per-page')).toBeTruthy();
		expect(
			screen
				.getByTestId('test-table-page-size-trigger')
				.getAttribute('aria-label'),
		).toBe('rows-per-page');
	});

	test('locks the search input with the shared, keyed title while a selection is active', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
				selection={createSelection({ 'row-1': true })}
			/>,
		);

		expect(screen.getByTestId('test-table-search').getAttribute('title')).toBe(
			SELECTION_LOCKED_TITLE_KEY,
		);
	});

	// shell F4: the search input, page label, and pager buttons used to be
	// hardcoded English — now routed through t() like the rest of the chrome.
	test('routes the search aria-label, page label, and pager button labels through t()', () => {
		render(
			<DataTable
				{...baseProps}
				rows={rows}
				query={{ ...baseProps.query, isError: false }}
			/>,
		);

		expect(
			screen.getByTestId('test-table-search').getAttribute('aria-label'),
		).toBe('search');
		expect(screen.getByTestId('test-table-page-label').textContent).toBe(
			'page-n',
		);
		expect(
			screen.getByTestId('test-table-prev-page').getAttribute('aria-label'),
		).toBe('previous-page');
		expect(
			screen.getByTestId('test-table-next-page').getAttribute('aria-label'),
		).toBe('next-page');
	});

	test('falls back to the t()-driven placeholder when no explicit searchPlaceholder is passed', () => {
		render(
			<DataTable
				{...baseProps}
				rows={rows}
				query={{ ...baseProps.query, isError: false }}
			/>,
		);

		expect(
			(screen.getByTestId('test-table-search') as HTMLInputElement).placeholder,
		).toBe('search');
	});
});

describe('DataTable a11y', () => {
	test('row selection checkbox and header controls route their labels through t()', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
				selection={createSelection({})}
			/>,
		);

		expect(screen.getByTestId('test-table-card').getAttribute('role')).toBe(
			'grid',
		);
		expect(screen.getByLabelText('select-all-rows')).toBeTruthy();
	});

	test('defaults the row checkbox label to the row id, and honors a custom getRowLabel', () => {
		const { rerender } = render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
				selection={createSelection({})}
			/>,
		);

		// The mock now interpolates {{name}}, so this genuinely fails if
		// getRowLabel stops being invoked (e.g. regresses to a hardcoded
		// string) instead of always passing regardless of the label content.
		expect(screen.getByLabelText('Select row-1')).toBeTruthy();
		expect(screen.getByLabelText('Select row-2')).toBeTruthy();

		rerender(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					isError: false,
				}}
				rows={rows}
				selection={createSelection({})}
				getRowLabel={(row) => row.name}
			/>,
		);

		expect(screen.getByLabelText('Select Alice')).toBeTruthy();
		expect(screen.getByLabelText('Select Bob')).toBeTruthy();
	});

	// The grid keys are the library's (`navigation="grid"`): the contract here is
	// that the table asks for them and nothing of ours steals a key.
	describe('DataTable grid keyboard navigation (r3-shell-F8)', () => {
		const multiColumnColumns: ColumnDef<TestRow>[] = [
			{
				meta: { icon: IconUsers, width: 'fluid' },
				id: 'name',
				accessorKey: 'name',
				header: 'Name',
				cell: ({ getValue }) => String(getValue()),
			},
			{
				meta: { icon: IconUsers, width: 'fluid' },
				id: 'id',
				accessorKey: 'id',
				header: 'ID',
				cell: ({ getValue }) => String(getValue()),
			},
		];

		const cellAt = (rowIndex: number, cellIndex: number): HTMLElement =>
			screen
				.getByTestId('test-table-rows')
				.querySelectorAll('tbody tr')
				.item(rowIndex)
				.querySelectorAll('td')
				.item(cellIndex) as HTMLElement;

		const renderGrid = () =>
			render(
				<DataTable
					{...baseProps}
					query={{
						...baseProps.query,
						isError: false,
					}}
					columns={multiColumnColumns}
					rows={rows}
				/>,
			);

		test('only one body cell is a tab stop at a time, not every cell', () => {
			renderGrid();

			const cells = [
				...screen
					.getByTestId('test-table-rows')
					.querySelectorAll('td[data-slot="table-cell"]'),
			];
			expect(cells.length).toBe(rows.length * 2);
			expect(
				cells.filter((cell) => cell.getAttribute('tabindex') === '0'),
			).toEqual([cellAt(0, 0)]);
		});

		test('the arrows move between cells, and stop at the edges', () => {
			renderGrid();
			const start = cellAt(0, 0);
			start.focus();

			fireEvent.keyDown(start, { key: 'ArrowRight' });
			expect(document.activeElement).toBe(cellAt(0, 1));

			fireEvent.keyDown(cellAt(0, 1), { key: 'ArrowRight' });
			expect(document.activeElement).toBe(cellAt(0, 1));

			fireEvent.keyDown(cellAt(0, 1), { key: 'ArrowDown' });
			expect(document.activeElement).toBe(cellAt(1, 1));

			fireEvent.keyDown(cellAt(1, 1), { key: 'Home' });
			expect(document.activeElement).toBe(cellAt(1, 0));
		});
	});
});

// #2291 / review-tokens BLOCKER 2: a page built directly on DataTable must
// resolve the query's error, not fall back to the historical always-retry
// surface. 403 paints « Accès refusé » with no action; 5xx keeps Réessayer.
describe('DataTable one error state (#2291)', () => {
	test('a 403 renders the access-denied title without a Retry action', () => {
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					error: Object.assign(new Error('Forbidden'), { status: 403 }),
				}}
			/>,
		);

		expect(screen.getByText('Access denied')).toBeTruthy();
		// #2291: a 403 renders the shared forbidden copy, never the server detail.
		expect(screen.getByText('forbidden-description')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
	});

	test('a 500 keeps the retry action and renders the server title', () => {
		const onRetry = vi.fn<QueryDisplayQuery['refetch']>();
		render(
			<DataTable
				{...baseProps}
				query={{
					...baseProps.query,
					error: Object.assign(new Error('Trace id: abc'), { status: 500 }),
					refetch: onRetry,
				}}
			/>,
		);

		expect(screen.getByText('Unable to load')).toBeTruthy();
		expect(screen.queryByText(/Trace id: abc/)).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

		expect(onRetry).toHaveBeenCalledTimes(1);
	});
});

describe('DataTableStates (extracted)', () => {
	test('renders the skeleton card for the loading state', () => {
		render(
			<DataTableStates
				testId="states"
				bodyState="loading"
				resolvedRowHeight={48}
				onRetry={noop}
			/>,
		);

		expect(screen.getByTestId('states-loading')).toBeTruthy();
		expect(screen.queryByTestId('states-error')).toBeNull();
	});

	test('renders the error surface with a retry action', () => {
		const onRetry = vi.fn<() => void>();
		render(
			<DataTableStates
				testId="states"
				bodyState="error"
				resolvedRowHeight={48}
				onRetry={onRetry}
			/>,
		);

		expect(screen.getByText('List unavailable')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	test('renders the empty surface with custom actions', () => {
		render(
			<DataTableStates
				testId="states"
				bodyState="empty"
				resolvedRowHeight={48}
				onRetry={noop}
				emptyActions={<button type="button">Invite</button>}
			/>,
		);

		expect(screen.getByText('Nothing here — yet')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Invite' })).toBeTruthy();
	});

	test('renders the no-match surface for a search with no results', () => {
		render(
			<DataTableStates
				testId="states"
				bodyState="no-match"
				resolvedRowHeight={48}
				onRetry={noop}
				noResult={{ cause: 'search', onClear: noop }}
			/>,
		);

		expect(screen.getByText('No matches for that search')).toBeTruthy();
		expect(screen.getByText('Nothing matches your search.')).toBeTruthy();
	});

	test('renders nothing for the rows state', () => {
		const { container } = render(
			<DataTableStates
				testId="states"
				bodyState="rows"
				resolvedRowHeight={48}
				onRetry={noop}
			/>,
		);

		expect(container.innerHTML).toBe('');
	});
});
