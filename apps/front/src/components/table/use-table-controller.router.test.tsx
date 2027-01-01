/**
 * @vitest-environment jsdom
 */
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
	useRouter,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

import { useTableController } from './use-table-controller';

type ListSearch = TableSearchParams & { drawer?: string };

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };

// The real router and the real hook: the list writes its search to the address
// after the debounce, and a row link opens another page.
const buildRouter = (history: ReturnType<typeof createMemoryHistory>) => {
	const rootRoute = createRootRoute({
		component: Outlet,
		staticData: { crumbs: 'shell' },
	});
	const listRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: '/list',
		staticData: { crumbs: 'shell' },
		validateSearch: (raw: Record<string, unknown>): ListSearch => ({
			q: typeof raw.q === 'string' ? raw.q : undefined,
			drawer: typeof raw.drawer === 'string' ? raw.drawer : undefined,
		}),
		component: function List() {
			const search = listRoute.useSearch();
			const router = useRouter();
			// The app's registered route types do not know this test router.
			const navigate = router.navigate as (options: {
				search: ListSearch | ((prev: ListSearch) => ListSearch);
			}) => Promise<void>;
			const table = useTableController({
				search,
				onSearchChange: (next) => void navigate({ search: next as ListSearch }),
				defaultSort: DEFAULT_SORT,
				defaultSize: 25,
			});

			return (
				<div>
					<input
						aria-label="search"
						value={table.search.draft}
						onChange={(event) => table.search.onDraftChange(event.target.value)}
					/>
					<button
						type="button"
						onClick={() =>
							void (
								router.navigate as (options: { to: string }) => Promise<void>
							)({
								to: '/row/1',
							})
						}
					>
						row
					</button>
					<button
						type="button"
						onClick={() =>
							void navigate({ search: (prev) => ({ ...prev, drawer: 'a' }) })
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
		path: '/row/$id',
		staticData: { crumbs: 'shell' },
		// The page takes a moment to open: the list stays on screen meanwhile.
		loader: () => new Promise<void>((resolve) => setTimeout(resolve, 2000)),
		component: () => <p>row page</p>,
	});

	return createRouter({
		routeTree: rootRoute.addChildren([listRoute, rowRoute]),
		history,
	});
};

const mountList = async () => {
	const history = createMemoryHistory({ initialEntries: ['/list'] });
	const router = buildRouter(history);
	render(<RouterProvider router={router} />);
	await act(async () => {
		await vi.advanceTimersByTimeAsync(0);
	});

	return { router, history };
};

const type = (value: string) =>
	fireEvent.change(screen.getByLabelText('search'), { target: { value } });

const settle = (ms: number) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

describe('useTableController with the real router', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		cleanup();
		vi.useRealTimers();
	});

	test('a search typed just before a row opens does not cancel the opening', async () => {
		const { router } = await mountList();

		type('acme');
		await settle(100);
		fireEvent.click(screen.getByText('row'));
		await settle(1000);
		await settle(2000);

		expect(router.state.location.pathname).toBe('/row/1');
		expect(screen.getByText('row page')).toBeTruthy();
	});

	test('a search typed while nothing opens is still written to the address', async () => {
		const { router } = await mountList();

		type('acme');
		await settle(400);

		expect(router.state.location.search).toMatchObject({ q: 'acme' });
	});

	test('a drawer opened by the address on the same page keeps the pending search', async () => {
		const { router } = await mountList();

		type('acme');
		await settle(100);
		fireEvent.click(screen.getByText('drawer'));
		await settle(400);

		expect(router.state.location.pathname).toBe('/list');
		expect(router.state.location.search).toMatchObject({
			q: 'acme',
			drawer: 'a',
		});
	});

	test('Back after a committed search returns to the previous address', async () => {
		const { router, history } = await mountList();

		type('acme');
		await settle(400);
		act(() => history.back());
		await settle(100);

		expect(router.state.location.search).not.toHaveProperty('q', 'acme');
	});
});
