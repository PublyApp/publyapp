/** @vitest-environment jsdom */
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
	restoreShellScrollWhileLoading,
	SHELL_SCROLL_ID,
	shellScrollOptions,
} from './shell-scroll';

const LIST = '/staff/audit-logs';
const DETAIL = '/staff/dashboard';
const ROW_HEIGHT = 100;
let loadedRows = 0;

/** jsdom has no layout: a scroller here can go as far as it has rows. */
const layOut = (element: HTMLElement | null) => {
	if (!element || Object.hasOwn(element, 'scrollTop')) {
		return;
	}
	let top = 0;
	const clamp = () =>
		Math.min(top, element.querySelectorAll('li').length * ROW_HEIGHT);
	Object.defineProperty(element, 'scrollTop', {
		// Like a browser, a page that became too short loses the old position.
		get: () => {
			top = clamp();
			return top;
		},
		set: (next: number) => {
			top = next;
			top = clamp();
			fireEvent.scroll(element);
		},
	});
	element.scrollTo = (options) => {
		element.scrollTop = (options as ScrollToOptions).top ?? 0;
	};
};

const Rows = () => {
	const [count, setCount] = useState(loadedRows);

	return (
		<>
			<button type="button" onClick={() => setCount(10)}>
				load
			</button>
			<div ref={layOut} data-scroll-restoration-id="list-rows">
				<ul>
					{Array.from({ length: count }, (_, index) => (
						<li key={index}>row</li>
					))}
				</ul>
			</div>
		</>
	);
};

const renderShell = () => {
	const root = createRootRoute({
		staticData: { crumbs: 'shell' },
		component: () => (
			<main ref={layOut} data-scroll-restoration-id={SHELL_SCROLL_ID}>
				<Outlet />
			</main>
		),
	});
	const page = (path: string) =>
		createRoute({
			getParentRoute: () => root,
			path,
			staticData: { crumbs: 'shell' },
			component: () => <Rows />,
		});
	const router = createRouter({
		routeTree: root.addChildren([page(LIST), page(DETAIL)]),
		history: createMemoryHistory({ initialEntries: [LIST] }),
		...shellScrollOptions,
	});
	restoreShellScrollWhileLoading(router);
	render(<RouterProvider router={router} />);

	return router;
};

const shell = () => screen.getByRole('main');
const list = () => shell().querySelector<HTMLElement>('div')!;

describe('the scroll position of the shell', () => {
	beforeEach(() => {
		loadedRows = 10;
		vi.stubGlobal('scrollTo', vi.fn<() => void>());
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	/** Leaves the list at 700 px for the detail page. */
	const leaveTheList = async () => {
		const router = renderShell();
		await screen.findByText('load');
		shell().scrollTop = 700;
		list().scrollTop = 300;
		await act(() => router.navigate({ to: DETAIL }));

		return router;
	};

	const goBack = async (router: Awaited<ReturnType<typeof leaveTheList>>) => {
		act(() => router.history.back());
		await waitFor(() =>
			expect(router.state.resolvedLocation?.pathname).toBe(LIST),
		);
	};

	test('a new page opens at its top, and so does a list inside it', async () => {
		await leaveTheList();

		expect(shell().scrollTop).toBe(0);
		expect(list().scrollTop).toBe(0);
	});

	test('Back and Forward return to the place left', async () => {
		const router = await leaveTheList();
		shell().scrollTop = 200;

		await goBack(router);
		expect(shell().scrollTop).toBe(700);
		expect(list().scrollTop).toBe(300);

		act(() => router.history.forward());
		await waitFor(() => expect(shell().scrollTop).toBe(200));
	});

	test('a change of the search that keeps the scroll does not move the page, and neither does Back', async () => {
		const router = renderShell();
		await screen.findByText('load');
		shell().scrollTop = 700;

		await act(() =>
			router.navigate({
				to: LIST,
				search: { q: 'acme' },
				resetScroll: false,
			}),
		);
		expect(shell().scrollTop).toBe(700);

		act(() => router.history.back());
		await waitFor(() =>
			expect(router.state.resolvedLocation?.search).toEqual({}),
		);
		expect(shell().scrollTop).toBe(700);
	});

	test('Back returns to the place left once the rows are loaded', async () => {
		const router = await leaveTheList();
		loadedRows = 1;

		await goBack(router);
		expect(shell().scrollTop).toBe(100);

		fireEvent(
			screen.getByText('load'),
			new MouseEvent('click', { bubbles: true }),
		);
		await waitFor(() => expect(shell().scrollTop).toBe(700));
	});

	test('a user who moves while the rows load is left alone', async () => {
		const router = await leaveTheList();
		loadedRows = 1;

		await goBack(router);
		fireEvent.wheel(shell());
		fireEvent.click(screen.getByText('load'));
		await screen.findAllByText('row');

		expect(shell().scrollTop).toBe(100);
	});
});
