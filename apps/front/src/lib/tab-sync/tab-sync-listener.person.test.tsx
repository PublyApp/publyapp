/**
 * @vitest-environment jsdom
 */
import {
	QueryClient,
	QueryClientProvider,
	useQuery,
} from '@tanstack/react-query';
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
import { currentUserApi } from '~/lib/query/auth';

type Handler = (data: unknown) => void;

const mocks = vi.hoisted(() => ({
	auth: null as Handler | null,
	whoAmI: vi.fn<() => Promise<{ id: string }>>(),
	pageRead: vi.fn<() => Promise<string>>(),
	leave: vi.fn<(navigate: unknown) => Promise<void>>(),
	ask: vi.fn<(navigate: unknown) => void>(),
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

// The browser's page load is the only thing replaced: it cannot run in jsdom.
vi.mock('./leave-for-new-person', () => ({
	leaveForNewPerson: mocks.leave,
	askToLeaveForNewPerson: mocks.ask,
}));

import { TabSyncListener } from './tab-sync-listener';

const SHARED_KEY = 'publyapp:signed-in-person';

/** What the open page reads for the person it was drawn for. */
const PageRead = () => {
	useQuery({ queryKey: ['page-data'], queryFn: mocks.pageRead });
	return null;
};

const TypedInput = () => {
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
const TypedDrawer = () => {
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

const open = async (path: string, personRead = true) => {
	const root = createRootRoute({
		component: () => (
			<>
				<TabSyncListener />
				<PageRead />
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
				page('/tenant/form', TypedInput),
				page('/tenant/drawer', TypedDrawer),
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
	await waitFor(() => expect(mocks.pageRead).toHaveBeenCalledTimes(1));
	if (!personRead) {
		return;
	}
	// The shell's user menu reads the current user; here the test does.
	await act(async () => {
		await queryClient.query(currentUserApi.me.getFetchOptions());
	});
};

const announceSignIn = async () => {
	await act(async () => {
		mocks.auth?.({ type: 'login' });
	});
};

const comeBackToFront = async () => {
	await act(async () => {
		window.dispatchEvent(new Event('focus'));
	});
};

const settle = () =>
	act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 150));
	});

const typedText = () =>
	(screen.getByLabelText('typed') as HTMLInputElement).value;

beforeEach(() => {
	window.localStorage.clear();
	mocks.whoAmI.mockResolvedValue({ id: 'alice' });
	mocks.pageRead.mockResolvedValue('alice data');
	mocks.leave.mockResolvedValue(undefined);
});

afterEach(() => {
	cleanup();
	queryClient.clear();
	mocks.auth = null;
	mocks.whoAmI.mockReset();
	mocks.pageRead.mockReset();
	mocks.leave.mockReset();
	mocks.ask.mockReset();
	mocks.leave.mockResolvedValue(undefined);
});

describe.each([
	['a page form', '/tenant/form'],
	['a drawer', '/tenant/drawer'],
])('a tab showing %s with typed text', (_name, path) => {
	test('another person signs in: the tab leaves once, and the old page is never read again', async () => {
		await open(path);
		mocks.whoAmI.mockResolvedValue({ id: 'bob' });

		await announceSignIn();
		await settle();

		expect(mocks.leave).toHaveBeenCalledTimes(1);
		expect(mocks.pageRead).toHaveBeenCalledTimes(1);
		expect(screen.queryByText('sign-in')).toBeNull();
	});

	test('the person on screen was never known: a sign-in asks the page to leave, so its own question protects typed text', async () => {
		await open(path, false);

		await announceSignIn();
		await settle();

		expect(mocks.ask).toHaveBeenCalledTimes(1);
		expect(mocks.leave).not.toHaveBeenCalled();
		expect(mocks.pageRead).toHaveBeenCalledTimes(1);
	});

	test('the same person signs in again: nothing is left, the page is read again, text kept', async () => {
		await open(path);

		await announceSignIn();
		await waitFor(() => expect(mocks.pageRead).toHaveBeenCalledTimes(2));

		expect(mocks.leave).not.toHaveBeenCalled();
		expect(typedText()).toBe('typed text');
	});

	test('the answer fails: nothing is decided, nothing re-read, the shared value stays', async () => {
		await open(path);
		// Another tab wrote the second person; this tab's read then fails.
		window.localStorage.setItem(SHARED_KEY, 'bob');
		mocks.whoAmI.mockRejectedValue(new Error('network'));

		await announceSignIn();
		await settle();

		expect(mocks.leave).not.toHaveBeenCalled();
		expect(mocks.pageRead).toHaveBeenCalledTimes(1);
		expect(window.localStorage.getItem(SHARED_KEY)).toBe('bob');
		expect(typedText()).toBe('typed text');
	});

	test('back at the front with another person in the shared value: asks the server, and its answer leaves', async () => {
		await open(path);
		window.localStorage.setItem(SHARED_KEY, 'bob');
		mocks.whoAmI.mockResolvedValue({ id: 'bob' });

		await comeBackToFront();
		await settle();

		expect(mocks.whoAmI).toHaveBeenCalledTimes(2);
		expect(mocks.leave).toHaveBeenCalledTimes(1);
		expect(screen.queryByText('sign-in')).toBeNull();
	});

	test('back at the front with a wrong shared value: the server says it is the same person, so the tab stays and the value is corrected', async () => {
		await open(path);
		window.localStorage.setItem(SHARED_KEY, 'bob');

		await comeBackToFront();
		await settle();

		expect(mocks.leave).not.toHaveBeenCalled();
		expect(window.localStorage.getItem(SHARED_KEY)).toBe('alice');
		expect(typedText()).toBe('typed text');
	});

	test('back at the front when the answer fails: nothing is decided', async () => {
		await open(path);
		window.localStorage.setItem(SHARED_KEY, 'bob');
		mocks.whoAmI.mockRejectedValue(new Error('network'));

		await comeBackToFront();
		await settle();

		expect(mocks.leave).not.toHaveBeenCalled();
		expect(screen.queryByText('sign-in')).toBeNull();
		expect(window.localStorage.getItem(SHARED_KEY)).toBe('bob');
	});

	test('back at the front with nothing different: no request at all', async () => {
		await open(path);
		expect(window.localStorage.getItem(SHARED_KEY)).toBe('alice');
		mocks.whoAmI.mockClear();

		await comeBackToFront();
		await settle();

		expect(mocks.whoAmI).not.toHaveBeenCalled();
		expect(mocks.leave).not.toHaveBeenCalled();
	});
});
