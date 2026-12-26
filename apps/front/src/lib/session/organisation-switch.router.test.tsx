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
	useBlocker,
	useNavigate,
} from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';
import {
	applyOrganisationSwitch,
	goToOrganisation,
} from '~/lib/session/organisation-switch';
import {
	forgetSelectedTenantId,
	readSelectedTenantId,
} from '~/lib/session/selected-tenant-storage';

// A page with unsaved text blocks a navigation the way a dirty drawer does.
const DirtyPage = () => {
	const navigate = useNavigate();
	const blocker = useBlocker({
		shouldBlockFn: () => true,
		withResolver: true,
	});

	return (
		<div>
			<button
				type="button"
				onClick={() => void goToOrganisation(navigate, 't-2')}
			>
				switch
			</button>
			{blocker.status === 'blocked' ? (
				<>
					<button type="button" onClick={() => blocker.reset()}>
						stay
					</button>
					<button type="button" onClick={() => blocker.proceed()}>
						leave
					</button>
				</>
			) : null}
		</div>
	);
};

const setup = () => {
	const root = createRootRoute({
		component: () => <Outlet />,
		staticData: { crumbs: 'shell' },
	});
	const tenant = createRoute({
		getParentRoute: () => root,
		path: '/tenant',
		staticData: { crumbs: 'shell' },
		component: () => <Outlet />,
		beforeLoad: ({ location, preload }) =>
			applyOrganisationSwitch({ state: location.state, preload }),
	});
	const posts = createRoute({
		getParentRoute: () => tenant,
		path: '/posts',
		staticData: { crumbs: 'shell' },
		component: DirtyPage,
	});
	const account = createRoute({
		getParentRoute: () => tenant,
		path: '/account',
		staticData: { crumbs: 'shell' },
		component: () => <p>home</p>,
	});
	const router = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree: root.addChildren([tenant.addChildren([posts, account])]),
			history: createMemoryHistory({ initialEntries: ['/tenant/posts'] }),
		}),
	);
	render(<RouterProvider router={router} />);

	return router;
};

afterEach(() => {
	cleanup();
	forgetSelectedTenantId();
});

describe('switching organisation from a page with unsaved text', () => {
	test('Stay changes nothing, Leave switches and opens the home page', async () => {
		const router = setup();
		const click = async (name: string) => {
			await act(async () => {
				(await screen.findByText(name)).click();
			});
		};

		await click('switch');
		await screen.findByText('stay');
		expect(readSelectedTenantId()).toBeNull();

		await click('stay');
		expect(router.state.location.pathname).toBe('/tenant/posts');
		expect(readSelectedTenantId()).toBeNull();

		await click('switch');
		await click('leave');
		await waitFor(() =>
			expect(router.state.location.pathname).toBe('/tenant/account'),
		);
		expect(readSelectedTenantId()).toBe('t-2');
	});
});
