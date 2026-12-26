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
import { widenOptions } from '~/__tests__/support/preload-harness';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';

type Handler = (data: unknown) => void;

const mocks = vi.hoisted(() => ({
	auth: null as Handler | null,
	whoAmI: vi.fn<() => Promise<{ id: string }>>(),
}));

vi.mock('~/lib/api-client/client-manager', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/api-client/client-manager')>()),
	getClientManager: () => ({
		getOrCreateSessionClient: () => ({
			auth: { userAuthData: { get: mocks.whoAmI } },
		}),
	}),
}));

vi.mock('./broadcast-sync', () => ({
	AUTH_SYNC_CHANNEL: 'publyapp:auth-sync',
	THEME_SYNC_CHANNEL: 'publyapp:theme-sync',
	LOCALE_SYNC_CHANNEL: 'publyapp:locale-sync',
	useBroadcastSync: (name: string, handler: Handler) => {
		if (name === 'publyapp:auth-sync') {
			mocks.auth = handler;
		}
	},
}));

import { currentUserApi } from '~/lib/query/auth';

import { TabSyncListener } from './tab-sync-listener';

const DirtyForm = () => {
	const [text, setText] = useState('');
	useLeaveGuard(() => text !== '');
	return (
		<input
			aria-label="typed"
			value={text}
			onChange={(event) => setText(event.target.value)}
		/>
	);
};
const DirtyDrawer = () => {
	const [text, setText] = useState('');
	useUnsavedChangesGuard({
		isOpen: true,
		isDirty: text !== '',
		onOpenChange: () => undefined,
	});
	return (
		<input
			aria-label="typed"
			value={text}
			onChange={(event) => setText(event.target.value)}
		/>
	);
};

const queryClient = new QueryClient({
	defaultOptions: { queries: { retry: false } },
});

const open = async (path: string) => {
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
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
	fireEvent.change(await screen.findByLabelText('typed'), {
		target: { value: 'typed text' },
	});
	await waitFor(() => expect(mocks.whoAmI).toHaveBeenCalledTimes(1));
	await waitFor(() =>
		expect(queryClient.getQueryData(currentUserApi.me.getKey())).toBeTruthy(),
	);
};

const learnLogin = async (personId: string) => {
	mocks.whoAmI.mockResolvedValue({ id: personId });
	await act(async () => {
		mocks.auth?.({ type: 'login' });
	});
};

beforeEach(() => {
	window.localStorage.clear();
	mocks.whoAmI.mockResolvedValue({ id: 'alice' });
});

afterEach(() => {
	cleanup();
	queryClient.clear();
	mocks.auth = null;
	mocks.whoAmI.mockReset();
});

const PAGES = [
	['a page form', '/tenant/form'],
	['a drawer', '/tenant/drawer'],
] as const;

describe.each(PAGES)('a tab showing %s with typed text', (_name, path) => {
	test('another person signing in elsewhere: leaves without a question, nothing kept', async () => {
		await open(path);

		await learnLogin('bob');

		await waitFor(() => expect(screen.getByText('sign-in')).toBeTruthy());
		expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
	});

	test('the same person signing in again: stays, text kept', async () => {
		await open(path);

		await learnLogin('alice');

		await waitFor(() => expect(mocks.whoAmI).toHaveBeenCalledTimes(2));
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 200));
		});
		expect(screen.queryByText('sign-in')).toBeNull();
		expect((screen.getByLabelText('typed') as HTMLInputElement).value).toBe(
			'typed text',
		);
	});

	test('a refetch of the current user that names another person: leaves', async () => {
		await open(path);
		mocks.whoAmI.mockResolvedValue({ id: 'bob' });

		await act(async () => {
			await queryClient.refetchQueries({
				queryKey: currentUserApi.getKey(),
			});
		});

		await waitFor(() => expect(screen.getByText('sign-in')).toBeTruthy());
	});

	test('a tab that missed the message follows when it comes back to the front', async () => {
		await open(path);
		window.localStorage.setItem('publyapp:signed-in-person', 'bob');

		act(() => {
			window.dispatchEvent(new Event('focus'));
		});

		await waitFor(() => expect(screen.getByText('sign-in')).toBeTruthy());
	});

	test('coming back to the front after the same person: stays', async () => {
		await open(path);

		act(() => {
			window.dispatchEvent(new Event('focus'));
		});

		expect(screen.queryByText('sign-in')).toBeNull();
		expect((screen.getByLabelText('typed') as HTMLInputElement).value).toBe(
			'typed text',
		);
	});
});
