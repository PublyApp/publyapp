/** @vitest-environment jsdom */
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
	useRouterState,
} from '@tanstack/react-router';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';
import { tabBrowserStorage } from '~/lib/browser-storage/browser-storage-instance';

import {
	forgetVisitedPaths,
	useBackToParent,
	useTrackVisitedPaths,
} from './use-back-to-parent';

const PARENTS = new Map([
	['/detail', '/list'],
	['/tab', '/detail'],
	['/edit', '/detail'],
]);

/** Like the app's shell: it stays mounted while the pages change. */
const Shell = () => {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	useTrackVisitedPaths(pathname);
	const goBack = useBackToParent(PARENTS.get(pathname));

	return (
		<>
			<button type="button" onClick={goBack}>
				arrow
			</button>
			<Outlet />
		</>
	);
};

const makeRouter = (initial: string[]) => {
	const root = createRootRoute({
		component: Shell,
		staticData: { crumbs: 'shell' },
	});
	const page = (path: string, component: () => React.ReactNode) =>
		createRoute({
			getParentRoute: () => root,
			path,
			component,
			staticData: { crumbs: 'shell' },
		});
	const router = createRouter({
		routeTree: root.addChildren([
			page('/list', () => <p>list</p>),
			page('/other', () => <p>other</p>),
			page('/detail', () => <p>detail</p>),
			page('/tab', () => <p>tab</p>),
			page('/edit', () => <p>edit</p>),
		]),
		history: createMemoryHistory({
			initialEntries: initial,
			initialIndex: initial.length - 1,
		}),
	});

	return router;
};

afterEach(() => {
	cleanup();
	tabBrowserStorage.remove('publyapp:visited-paths');
});

const toDetail = widenOptions<
	Parameters<ReturnType<typeof makeRouter>['navigate']>[0]
>({ to: '/detail' });

const goTo = (router: ReturnType<typeof makeRouter>, to: string) =>
	router.navigate(widenOptions<Parameters<typeof router.navigate>[0]>({ to }));

const goToSearch = (
	router: ReturnType<typeof makeRouter>,
	search: Record<string, string>,
	replace = false,
) =>
	router.navigate(
		widenOptions<Parameters<typeof router.navigate>[0]>({
			to: '/list',
			search,
			replace,
		}),
	);

const visitedPaths = () =>
	JSON.parse(tabBrowserStorage.get('publyapp:visited-paths') ?? '[]');

const press = async () => {
	fireEvent.click(await screen.findByText('arrow'));
};

describe('useBackToParent', () => {
	test('coming from the parent, the arrow goes back one entry (filters and place kept)', async () => {
		const router = makeRouter(['/list?status=active']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		const go = vi.spyOn(router.history, 'go');

		fireEvent.click(await screen.findByText('arrow'));

		expect(go).toHaveBeenCalledWith(-1);
		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.search).toEqual({ status: 'active' });
	});

	test('coming from elsewhere, the arrow replaces the page with the parent', async () => {
		const router = makeRouter(['/other']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		const go = vi.spyOn(router.history, 'go');

		fireEvent.click(await screen.findByText('arrow'));

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(go).not.toHaveBeenCalled();
		expect(router.history.canGoBack()).toBe(true);
		router.history.back();
		await waitFor(() => expect(router.state.location.pathname).toBe('/other'));
	});

	test('a page opened by its own address (nothing before it) goes to the parent', async () => {
		const router = makeRouter(['/detail']);
		render(<RouterProvider router={router} />);

		fireEvent.click(await screen.findByText('arrow'));

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
	});

	test('filtered list, record, tab: the arrow twice lands on the filtered list', async () => {
		const router = makeRouter(['/list?status=active']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		await goTo(router, '/tab');

		await press();
		await waitFor(() => expect(router.state.location.pathname).toBe('/detail'));
		await press();

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.search).toEqual({ status: 'active' });
	});

	test('filtered list, record, edit, save (back on the record): the arrow lands on the filtered list', async () => {
		const router = makeRouter(['/list?status=active']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		await goTo(router, '/edit');
		await router.navigate(toDetail);

		await press();

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.search).toEqual({ status: 'active' });
	});

	test('other page, record, list, browser Back, arrow: never lands on the other page', async () => {
		const router = makeRouter(['/other']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		await goTo(router, '/list');
		router.history.back();
		await waitFor(() => expect(router.state.location.pathname).toBe('/detail'));

		await press();

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.pathname).not.toBe('/other');
	});

	test('filtered list, record, other page, browser Back, arrow: the filter is kept', async () => {
		const router = makeRouter(['/list?status=active']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		await goTo(router, '/other');
		router.history.back();
		await waitFor(() => expect(router.state.location.pathname).toBe('/detail'));

		await press();

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.search).toEqual({ status: 'active' });
	});

	test('list, the same list filtered by a new entry, record, arrow: the filter is kept', async () => {
		const router = makeRouter(['/list']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await goToSearch(router, { status: 'active' });
		await router.navigate(toDetail);

		await press();

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.search).toEqual({ status: 'active' });
	});

	test('a replace on the same entry (typing in the search) is recorded: the arrow lands on the last search', async () => {
		const router = makeRouter(['/list']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await goToSearch(router, { q: 'a' }, true);
		await goToSearch(router, { q: 'ab' }, true);
		await router.navigate(toDetail);

		await press();

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.search).toEqual({ q: 'ab' });
	});

	test('after going back and then forward elsewhere, the slots after the new entry are dropped', async () => {
		const router = makeRouter(['/list']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		await goTo(router, '/tab');
		router.history.go(-2);
		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));

		await goTo(router, '/other');

		await waitFor(() => expect(visitedPaths()).toEqual(['/list', '/other']));
	});

	test('forgetVisitedPaths empties the record', async () => {
		const router = makeRouter(['/list']);
		render(<RouterProvider router={router} />);
		await waitFor(() => expect(visitedPaths()).toEqual(['/list']));

		forgetVisitedPaths();

		expect(visitedPaths()).toEqual([]);
	});
});
