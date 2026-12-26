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

import { useBackToParent, usePreviousPathname } from './use-back-to-parent';

/** Like the app's shell: it stays mounted while the pages change. */
const Shell = () => {
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const goBack = useBackToParent('/list', usePreviousPathname(pathname));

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
		]),
		history: createMemoryHistory({
			initialEntries: initial,
			initialIndex: initial.length - 1,
		}),
	});

	return router;
};

afterEach(cleanup);

const toDetail = widenOptions<
	Parameters<ReturnType<typeof makeRouter>['navigate']>[0]
>({ to: '/detail' });

describe('useBackToParent', () => {
	test('coming from the parent, the arrow goes back one entry (filters and place kept)', async () => {
		const router = makeRouter(['/list?status=active']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		const back = vi.spyOn(router.history, 'back');

		fireEvent.click(await screen.findByText('arrow'));

		expect(back).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(router.state.location.search).toEqual({ status: 'active' });
	});

	test('coming from elsewhere, the arrow replaces the page with the parent', async () => {
		const router = makeRouter(['/other']);
		render(<RouterProvider router={router} />);
		await screen.findByText('arrow');
		await router.navigate(toDetail);
		const back = vi.spyOn(router.history, 'back');

		fireEvent.click(await screen.findByText('arrow'));

		await waitFor(() => expect(router.state.location.pathname).toBe('/list'));
		expect(back).not.toHaveBeenCalled();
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
});
