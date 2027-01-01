/**
 * @vitest-environment jsdom
 */
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	redirect,
	RouterProvider,
	useRouter,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SearchField } from '~/components/list/search-field';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

import { useTableController } from './use-table-controller';

type ListSearch = TableSearchParams & { drawer?: string };
type Navigate = (options: {
	from?: string;
	to?: string;
	search?: ListSearch | ((prev: ListSearch) => ListSearch);
}) => Promise<void>;

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

// The real router with the two delayed writers of a list: the table
// controller's box and the `SearchField` box. Other pages take a moment to
// open, so the list stays on screen meanwhile.
const buildRouter = (history: ReturnType<typeof createMemoryHistory>) => {
	const rootRoute = createRootRoute({
		component: Outlet,
		staticData: { crumbs: 'shell' },
	});
	const listRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: '/list/$org',
		staticData: { crumbs: 'shell' },
		validateSearch: (raw: Record<string, unknown>): ListSearch => ({
			q: typeof raw.q === 'string' ? raw.q : undefined,
			drawer: typeof raw.drawer === 'string' ? raw.drawer : undefined,
		}),
		component: function List() {
			const search: ListSearch = listRoute.useSearch();
			const router = useRouter();
			// The app's registered route types do not know this test router.
			const navigate = router.navigate as Navigate;
			// Like the route's own `useNavigate`: the write is relative to the list.
			const write = (next: ListSearch) =>
				void navigate({ from: '/list/$org', search: next });
			const table = useTableController({
				search,
				onSearchChange: write,
				defaultSort: DEFAULT_SORT,
				defaultSize: 25,
			});

			return (
				<div>
					<p>address q={String(search.q)}</p>
					<input
						aria-label="hook"
						value={table.search.draft}
						onChange={(event) => table.search.onDraftChange(event.target.value)}
					/>
					<SearchField
						q={search.q ?? ''}
						onSearch={(q) => write({ ...search, q })}
						placeholder="field"
					/>
					{['row', 'bounce', 'B'].map((name) => (
						<button
							key={name}
							type="button"
							onClick={() =>
								void navigate({ to: name === 'B' ? '/list/B' : `/${name}` })
							}
						>
							{name}
						</button>
					))}
					<button
						type="button"
						onClick={() =>
							void navigate({
								from: '/list/$org',
								search: (prev) => ({ ...prev, drawer: 'a' }),
							})
						}
					>
						drawer
					</button>
				</div>
			);
		},
	});
	const rowRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: '/row',
		staticData: { crumbs: 'shell' },
		loader: () => wait(2000),
		component: () => <p>row page</p>,
	});
	const bounceRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: '/bounce',
		staticData: { crumbs: 'shell' },
		beforeLoad: async () => {
			await wait(600);
			throw redirect({ href: '/list/A' });
		},
	});

	return createRouter({
		routeTree: rootRoute.addChildren([listRoute, rowRoute, bounceRoute]),
		history,
		defaultPendingMs: 100_000,
	});
};

const mountList = async () => {
	const history = createMemoryHistory({ initialEntries: ['/list/A'] });
	const router = buildRouter(history);
	render(<RouterProvider router={router} />);
	await settle(0);

	return { router, history };
};

const settle = (ms: number) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

const BOXES = ['hook', 'field'] as const;
const box = (which: (typeof BOXES)[number]): HTMLInputElement =>
	(which === 'hook'
		? screen.getByLabelText('hook')
		: screen.getByRole('searchbox')) as HTMLInputElement;
const type = (which: (typeof BOXES)[number], value: string) =>
	fireEvent.change(box(which), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByText(name));

describe.each(BOXES)('a delayed search write from the %s box', (which) => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		cleanup();
		vi.useRealTimers();
	});

	test('does not cancel the opening of another page', async () => {
		const { router } = await mountList();

		type(which, 'acme');
		await settle(100);
		press('row');
		await settle(3500);

		expect(router.state.location.pathname).toBe('/row');
	});

	test('is still written when nothing opens', async () => {
		const { router } = await mountList();

		type(which, 'acme');
		await settle(400);

		expect(router.state.location.search).toMatchObject({ q: 'acme' });
	});

	test('is kept when a drawer opens on the same page', async () => {
		const { router } = await mountList();

		type(which, 'acme');
		await settle(100);
		press('drawer');
		await settle(400);

		expect(router.state.location.search).toMatchObject({
			q: 'acme',
			drawer: 'a',
		});
	});

	test('leaves the box on the address when Back returns to the list', async () => {
		const { router, history } = await mountList();

		type(which, 'acme');
		await settle(100);
		press('row');
		await settle(50);
		act(() => history.back());
		await settle(3000);

		expect(router.state.location.pathname).toBe('/list/A');
		expect(box(which).value).toBe('');
	});

	test('keeps a text typed again during the opening when Back returns to the list', async () => {
		const { router, history } = await mountList();

		type(which, 'ac');
		await settle(100);
		press('row');
		await settle(50);
		type(which, 'acme');
		await settle(50);
		act(() => history.back());
		await settle(3000);

		expect(router.state.location.search).toMatchObject({ q: 'acme' });
		expect(box(which).value).toBe('acme');
	});

	test('leaves the box on the address when the opened page redirects back', async () => {
		const { router } = await mountList();

		type(which, 'acme');
		await settle(100);
		press('bounce');
		await settle(3000);

		expect(router.state.location.pathname).toBe('/list/A');
		expect(box(which).value).toBe(router.state.location.search.q ?? '');
	});

	test('does not carry its text to the same list of other params', async () => {
		const { router } = await mountList();

		type(which, 'acme');
		await settle(100);
		press('B');
		await settle(3000);

		expect(router.state.location.pathname).toBe('/list/B');
		expect(box(which).value).toBe('');
	});
});
