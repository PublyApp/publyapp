/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';

type Handler = (data: unknown) => void;

const channel = vi.hoisted(() => ({ auth: null as Handler | null }));

vi.mock('./broadcast-sync', () => ({
	AUTH_SYNC_CHANNEL: 'publyapp:auth-sync',
	THEME_SYNC_CHANNEL: 'publyapp:theme-sync',
	LOCALE_SYNC_CHANNEL: 'publyapp:locale-sync',
	useBroadcastSync: (name: string, handler: Handler) => {
		if (name === 'publyapp:auth-sync') {
			channel.auth = handler;
		}
	},
}));

import { TabSyncListener } from './tab-sync-listener';

// A page form holding typed text, and a drawer holding typed text.
const DirtyForm = () => {
	useLeaveGuard(() => true);
	return <p>form</p>;
};
const DirtyDrawer = () => {
	useUnsavedChangesGuard({
		isOpen: true,
		isDirty: true,
		onOpenChange: () => undefined,
	});
	return <p>drawer</p>;
};

const setup = (path: string) => {
	const root = createRootRoute({
		component: () => (
			<>
				<TabSyncListener />
				<Outlet />
			</>
		),
		staticData: { crumbs: 'shell' },
	});
	const page = (to: string, component: () => React.JSX.Element) =>
		createRoute({
			getParentRoute: () => root,
			path: to,
			staticData: { crumbs: 'shell' },
			component,
		});
	const router = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree: root.addChildren([
				page('/tenant/form', DirtyForm),
				page('/tenant/drawer', DirtyDrawer),
				page('/login', () => <p>sign-in</p>),
			]),
			history: createMemoryHistory({ initialEntries: [path] }),
		}),
	);
	render(
		<QueryClientProvider client={new QueryClient()}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
};

afterEach(() => {
	cleanup();
	channel.auth = null;
});

describe('a sign-out in another tab', () => {
	test.each([
		['a page form with typed text', '/tenant/form', 'form'],
		['a drawer with typed text', '/tenant/drawer', 'drawer'],
	])('leaves %s without asking', async (_name, path, shown) => {
		setup(path);
		await screen.findByText(shown);

		act(() => {
			channel.auth?.({ type: 'logout' });
		});

		await waitFor(() => expect(screen.getByText('sign-in')).toBeTruthy());
	});
});
