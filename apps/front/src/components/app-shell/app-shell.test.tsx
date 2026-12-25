/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	isDesktop: true,
	workspaceTenantId: null as string | null,
	// Captures the `enabled` flag the shell passes to the picker hook — the
	// staff-surface regression guard below asserts it stays false there.
	workspacePickerEnabled: null as boolean | null,
	// When true, the picker-hook mock delegates to the REAL
	// `useResolvedWorkspaceTenantId` so the request-counting proof suite can
	// exercise the genuine hook -> query -> client chain. Default false keeps
	// every other describe on the cheap capture stub.
	useRealWorkspaceHook: false,
	// Number of times the faked tenant-scope client served a picker GET.
	pickerGetCallCount: 0,
	// #142 facade hook return value; `undefined` = loading/unresolved → the
	// full rail renders (the shell must not filter on an absent payload).
	tenantPermissions: undefined as string[] | undefined,
	// `enabled` option the shell passed to the permissions facade last render.
	permissionsEnabled: undefined as boolean | undefined,
	linkPrevSearch: {},
	// Not exercising breadcrumb behavior in this file (this app-shell unit
	// suite mocks the router wholesale — the AUTHORITATIVE breadcrumb tests
	// use a real router + real routeTree, see breadcrumb-contract.test.tsx).
	// A single `'shell'` match is enough for the OTHER describe blocks here
	// (secondary-panel toggle etc.) to render a harmless one-crumb trail.
	matches: [
		{
			pathname: '/staff/staff-users',
			params: {},
			staticData: { crumbs: 'shell' as const },
		},
	] as {
		pathname: string;
		params: Record<string, string>;
		staticData: Record<string, unknown>;
	}[],
}));

vi.mock('@tanstack/react-router', () => ({
	Link: ({
		children,
		to,
		search,
		activeOptions,
		resetScroll = true,
		...props
	}: {
		children?: ReactNode;
		to: string;
		search?: unknown;
		activeOptions?: { exact?: boolean };
		resetScroll?: boolean;
	}) => {
		const resolvedSearch =
			typeof search === 'function'
				? (search as (prev: unknown) => Record<string, unknown>)(
						mocks.linkPrevSearch,
					)
				: search;
		return createElement(
			'a',
			{
				href: to,
				'data-search':
					resolvedSearch !== undefined
						? JSON.stringify(resolvedSearch)
						: undefined,
				// The real TanStack Link writes aria-current="page" by itself on
				// any prefix match; passing exact activeOptions is what keeps the
				// automated ARIA state in sync with the visual ring.
				'data-reset-scroll': String(resetScroll),
				'data-active-options-exact': activeOptions?.exact ? 'true' : undefined,
				...props,
			},
			children,
		);
	},
	useMatches: ({ select }: { select: (matches: unknown[]) => void }) =>
		select(mocks.matches),
}));

vi.mock('./user-menu', () => ({
	AppShellUserMenu: () =>
		createElement('div', { 'data-testid': 'app-shell-user-menu-stub' }),
}));

vi.mock('~/lib/hooks/use-media-query', () => ({
	useMediaQuery: () => mocks.isDesktop,
}));

// Task 7 (C3): the shell mounts the needs-reconnect banner on tenant
// surfaces. These seams are mocked wholesale here because this suite has no
// QueryClient; the banner's own behaviour lives in its dedicated suite.
vi.mock('~/lib/query/tenants-for-picker', async (importOriginal) => {
	const original =
		await importOriginal<typeof import('~/lib/query/tenants-for-picker')>();
	return {
		...original,
		useResolvedWorkspaceTenantId: (options?: { enabled?: boolean }) => {
			if (mocks.useRealWorkspaceHook) {
				return original.useResolvedWorkspaceTenantId(options);
			}
			mocks.workspacePickerEnabled = options?.enabled ?? null;
			return mocks.workspaceTenantId;
		},
	};
});
// Counted stand-in for the tenant-scope API client: the proof suite asserts
// on how often the picker endpoint is actually asked for, per surface.
vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateTenantScopeClient: () => ({
			auth: {
				tenantsForPicker: {
					get: async () => {
						mocks.pickerGetCallCount += 1;
						return {
							tenants: [
								{
									id: { toString: () => 't-1' },
									name: 'Tenant One',
									code: 'T1',
									status: 'ACTIVE',
								},
							],
							activeCount: 1,
							totalCount: 1,
							hasSuspendedTenants: false,
						};
					},
				},
			},
		}),
	}),
}));
vi.mock('./_needs-reconnect-banner', () => ({
	NeedsReconnectBanner: () =>
		createElement(
			'div',
			{ 'data-testid': 'needs-reconnect-banner-stub' },
			'stub',
		),
}));

// #142 rail filtering lives behind this facade hook; mocked wholesale here so
// the shell suites exercise layout/breadcrumb/banner behaviour without a
// query layer. The AUTHORITATIVE permission-filter tests live in
// route-metadata.test.tsx (pure) and the e2e/integration surface.
vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: (options?: { enabled?: boolean }) => {
		mocks.permissionsEnabled = options?.enabled;
		if (mocks.tenantPermissions === undefined) {
			return { status: 'pending', can: () => false };
		}
		return {
			status: 'ready',
			can: (...keys: string[]) =>
				keys.every((key) => mocks.tenantPermissions?.includes(key)),
		};
	},
}));

vi.mock('~/components/ui/drawer', () => ({
	Drawer: ({ open, children }: { open: boolean; children: ReactNode }) =>
		open
			? createElement('div', { 'data-testid': 'drawer-root' }, children)
			: null,
	DrawerContent: ({
		children,
		...props
	}: {
		children: ReactNode;
		[key: string]: unknown;
	}) => createElement('div', props, children),
	DrawerHeader: ({ children }: { children: ReactNode }) =>
		createElement('div', null, children),
	DrawerTitle: ({ children }: { children: ReactNode }) =>
		createElement('h2', null, children),
	DrawerBody: ({
		children,
		...props
	}: {
		children: ReactNode;
		[key: string]: unknown;
	}) => createElement('div', props, children),
}));

import { ListFilterPanel } from '~/components/list/filter-panel';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { SIDEBAR_OPEN_STORAGE_KEY, useUiStore } from '~/lib/store/ui-store';

import { AppShell } from './app-shell';

const LIST_ROUTE = '/staff/staff-users';
const DETAIL_ROUTE = '/staff/staff-users/u-1';
const DETAIL_ROUTE_OTHER = '/staff/invitations/i-1';

const resetUiStore = () => {
	useUiStore.setState({
		colorScheme: 'light',
		sidebarOpen: true,
	});
};

describe('AppShell secondary-panel toggle', () => {
	beforeEach(() => {
		mocks.isDesktop = true;
		window.localStorage.clear();
		resetUiStore();
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	test('enables panel motion only after two post-hydration frames', () => {
		const frameCallbacks: FrameRequestCallback[] = [];
		vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
			frameCallbacks.push(callback);
			return frameCallbacks.length;
		});
		vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(
			() => undefined,
		);

		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		const workspace = screen.getByTestId('app-shell-shell');
		expect(workspace.hasAttribute('data-motion-ready')).toBe(false);

		act(() => frameCallbacks.shift()?.(0));
		expect(workspace.hasAttribute('data-motion-ready')).toBe(false);

		act(() => frameCallbacks.shift()?.(16));
		expect(workspace.getAttribute('data-motion-ready')).toBe('true');
	});

	test('list route: toggle is visible and open by default on desktop', () => {
		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		const workspace = screen.getByTestId('app-shell-shell');
		const panel = screen.getByTestId('app-shell-secondary-panel');
		expect(
			screen.getByRole('button', { name: 'collapse-navigation-panel' }),
		).toBeTruthy();
		expect(workspace.getAttribute('data-has-secondary-panel')).toBe('true');
		expect(workspace.getAttribute('data-panel-open')).toBe('true');
		expect(
			panel.querySelector('.app-shell-secondary-panel-inner'),
		).toBeTruthy();
		expect(panel.hasAttribute('inert')).toBe(false);
		expect(panel.hasAttribute('aria-hidden')).toBe(false);
	});

	test('list route to detail route preserves sidebarOpen without flipping', () => {
		const { rerender } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		expect(
			screen.getByRole('button', { name: 'collapse-navigation-panel' }),
		).toBeTruthy();
		expect(screen.getByTestId('app-shell-secondary-panel')).toBeTruthy();

		rerender(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		expect(
			screen.getByRole('button', { name: 'collapse-navigation-panel' }),
		).toBeTruthy();
		expect(screen.getByTestId('app-shell-secondary-panel')).toBeTruthy();
	});

	test('detail route still reflects a persisted open preference', () => {
		render(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		expect(
			screen.getByRole('button', { name: 'collapse-navigation-panel' }),
		).toBeTruthy();
		expect(screen.getByTestId('app-shell-secondary-panel')).toBeTruthy();
	});

	test('clicking the toggle on a detail route closes the panel', () => {
		render(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		fireEvent.click(
			screen.getByRole('button', { name: 'collapse-navigation-panel' }),
		);

		const workspace = screen.getByTestId('app-shell-shell');
		const panel = screen.getByTestId('app-shell-secondary-panel');
		expect(workspace.getAttribute('data-panel-open')).toBe('false');
		expect(panel.hasAttribute('inert')).toBe(true);
		expect(panel.getAttribute('aria-hidden')).toBe('true');
		expect(
			screen.getByRole('button', { name: 'expand-navigation-panel' }),
		).toBeTruthy();
	});

	test('detail-route choice carries over when navigating between detail routes', () => {
		const { rerender } = render(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		fireEvent.click(
			screen.getByRole('button', { name: 'collapse-navigation-panel' }),
		);
		expect(
			screen.getByTestId('app-shell-secondary-panel').hasAttribute('inert'),
		).toBe(true);

		rerender(
			<AppShell mode="authed" pathname={DETAIL_ROUTE_OTHER}>
				content
			</AppShell>,
		);

		expect(
			screen.getByTestId('app-shell-secondary-panel').hasAttribute('inert'),
		).toBe(true);
		expect(
			screen.getByRole('button', { name: 'expand-navigation-panel' }),
		).toBeTruthy();
	});

	test('detail route still reflects a persisted closed preference', () => {
		useUiStore.setState({ sidebarOpen: false });

		render(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		expect(
			screen.getByRole('button', { name: 'expand-navigation-panel' }),
		).toBeTruthy();
		const panel = screen.getByTestId('app-shell-secondary-panel');
		expect(panel.hasAttribute('inert')).toBe(true);
		expect(panel.getAttribute('aria-hidden')).toBe('true');
	});

	test('a persisted closed preference holds on the FIRST render, before any hydration effect (#936)', async () => {
		// The regression this pins: the store used to initialize to the open
		// default and only read localStorage inside ThemeHydrationListener's
		// post-commit effect, so the real shell rendered OPEN for one window
		// and then flipped — the rotating shell.spec.ts e2e flake class. The
		// store must instead seed itself from localStorage at module load, so
		// re-importing the module with the preference present must produce a
		// store whose INITIAL state is already collapsed.
		window.localStorage.setItem(SIDEBAR_OPEN_STORAGE_KEY, 'false');

		vi.resetModules();
		const { useUiStore: freshStore } = await import('~/lib/store/ui-store');

		expect(freshStore.getState().sidebarOpen).toBe(false);
	});

	test('below desktop width: toggle is hidden on both list and rail-only routes', () => {
		mocks.isDesktop = false;

		const { rerender } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);
		expect(
			screen.queryByRole('button', { name: 'collapse-navigation-panel' }),
		).toBeNull();
		expect(
			screen.queryByRole('button', { name: 'expand-navigation-panel' }),
		).toBeNull();
		expect(screen.queryByTestId('app-shell-secondary-panel')).toBeNull();

		rerender(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);
		expect(
			screen.queryByRole('button', { name: 'collapse-navigation-panel' }),
		).toBeNull();
		expect(
			screen.queryByRole('button', { name: 'expand-navigation-panel' }),
		).toBeNull();
		expect(screen.queryByTestId('app-shell-secondary-panel')).toBeNull();
	});
});

describe('AppShell navigation reality (no dead links, no fabricated data)', () => {
	beforeEach(() => {
		mocks.isDesktop = true;
		window.localStorage.clear();
		resetUiStore();
	});

	afterEach(() => {
		cleanup();
	});

	test('the rail renders only routes that actually exist — no audit-logs', () => {
		const { container } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		const railItemIds = Array.from(
			container.querySelectorAll('[data-rail-item]'),
		).map((el) => el.getAttribute('data-rail-item'));

		expect(railItemIds).toEqual(['dashboard', 'tenants', 'staff', 'jobs']);
	});

	test('the rail logo leads to the dashboard, not the staff-users list', () => {
		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		expect(
			screen
				.getByRole('link', { name: 'nav-workspace-home' })
				.getAttribute('href'),
		).toBe('/staff/dashboard');
	});

	test('a sub-page lights its own section entry only', () => {
		const { container } = render(
			<AppShell mode="authed" pathname="/staff/jobs/system-jobs">
				content
			</AppShell>,
		);

		const activeIds = Array.from(
			container.querySelectorAll('[data-rail-item][data-active="true"]'),
		).map((el) => el.getAttribute('data-rail-item'));

		expect(activeIds).toEqual(['jobs']);
	});

	test('the jobs rail section exposes its three destinations and exact active row', () => {
		render(
			<AppShell mode="authed" pathname="/staff/jobs/dead-letter">
				content
			</AppShell>,
		);

		expect(
			screen.getByRole('link', { name: 'nav-staff-jobs-dead-letter' }),
		).toBeTruthy();
		const activeRows = Array.from(
			document.querySelectorAll(
				'.app-shell-secondary-nav-link[data-active="true"]',
			),
		).map((el) => el.getAttribute('aria-current'));

		expect(activeRows).toEqual(['page']);
	});

	test('the tenant scope rail renders the shipped workspace modules', () => {
		// #818 F8: Organizations is hidden from the rail until its API exists.
		mocks.tenantPermissions = [
			TENANT_PERMISSION.accessSettings,
			TENANT_PERMISSION.postsView,
		];
		const { container } = render(
			<AppShell mode="authed" pathname="/tenant/account">
				content
			</AppShell>,
		);

		const railItemIds = Array.from(
			container.querySelectorAll('[data-rail-item]'),
		).map((el) => el.getAttribute('data-rail-item'));

		expect(railItemIds).toEqual(['account', 'settings', 'posts']);
	});

	test('a gated tenant entry stays a bone while the permissions are in flight', () => {
		mocks.tenantPermissions = undefined;
		const { container } = render(
			<AppShell mode="authed" pathname="/tenant/account">
				content
			</AppShell>,
		);

		const railItemIds = Array.from(
			container.querySelectorAll('[data-rail-item]'),
		).map((el) => el.getAttribute('data-rail-item'));

		expect(railItemIds).toEqual(['account']);
		// One entry-sized placeholder per withheld entry: nothing moves later.
		expect(container.querySelectorAll('.app-shell-rail-link')).toHaveLength(3);
	});

	test('no secondary-nav item ever renders a count badge', () => {
		const { container } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		expect(
			container.querySelector('.app-shell-secondary-nav-count'),
		).toBeNull();
	});

	test('a mobile nav affordance exists and opens the rail + panel items in a drawer', () => {
		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		const toggle = screen.getByTestId('app-shell-mobile-nav-toggle');
		expect(toggle).toBeTruthy();
		expect(screen.queryByTestId('drawer-root')).toBeNull();

		fireEvent.click(toggle);

		const drawer = screen.getByTestId('drawer-root');
		expect(drawer).toBeTruthy();

		const drawerRailItemIds = Array.from(
			drawer.querySelectorAll('[data-rail-item]'),
		).map((el) => el.getAttribute('data-rail-item'));
		expect(drawerRailItemIds).toEqual([
			'dashboard',
			'tenants',
			'staff',
			'jobs',
		]);

		// Each rail item must be reachable BY NAME in the drawer, not just by
		// testid/data-rail-item — a column of bare icon glyphs with only an
		// aria-label is ambiguous in a full-width sheet (r3-shell-F6).
		expect(
			within(drawer).getByRole('link', { name: 'nav-dashboard' }),
		).toBeTruthy();
		expect(
			within(drawer).getByRole('link', { name: 'nav-tenants' }),
		).toBeTruthy();
		expect(
			within(drawer).getByRole('link', { name: 'nav-staff' }),
		).toBeTruthy();
		expect(
			within(drawer).getByRole('link', { name: 'nav-staff-jobs' }),
		).toBeTruthy();
	});

	test('a navigation closes the open mobile drawer', () => {
		const { rerender } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		fireEvent.click(screen.getByTestId('app-shell-mobile-nav-toggle'));
		expect(screen.getByTestId('drawer-root')).toBeTruthy();

		rerender(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		expect(screen.queryByTestId('drawer-root')).toBeNull();
	});

	test('the shell disables the tenant permissions request on a staff surface and enables it on a tenant one', () => {
		const { unmount } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);
		expect(mocks.permissionsEnabled).toBe(false);
		unmount();

		render(
			<AppShell mode="authed" pathname="/tenant/account">
				content
			</AppShell>,
		);
		expect(mocks.permissionsEnabled).toBe(true);
	});

	test('the shell renders no SimpleBar wrapper — native styled scrollbars own the main area', () => {
		const { container } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		expect(container.querySelector('[data-simplebar]')).toBeNull();
		expect(container.querySelector('.simplebar-track')).toBeNull();
		const main = container.querySelector('.app-shell-main');
		expect(main?.getAttribute('data-simplebar')).toBeNull();
	});
});

describe('AppShell active panel row and panel persistence', () => {
	beforeEach(() => {
		mocks.isDesktop = true;
		window.localStorage.clear();
		resetUiStore();
	});

	afterEach(() => {
		cleanup();
	});

	test('only the panel row of the exact route is active', () => {
		render(
			<AppShell mode="authed" pathname="/staff/dashboard/activity">
				content
			</AppShell>,
		);

		const activeLinks = Array.from(
			document.querySelectorAll(
				'.app-shell-secondary-nav-link[data-active="true"]',
			),
		);
		expect(activeLinks).toHaveLength(1);
		expect(activeLinks[0]?.textContent).toBe('nav-dashboard-activity');
	});

	test('an index panel row lights up on its own page with a trailing slash or /index', () => {
		const { container, rerender } = render(
			<AppShell mode="authed" pathname="/staff/dashboard/">
				content
			</AppShell>,
		);

		let activeLinks = Array.from(
			container.querySelectorAll(
				'.app-shell-secondary-nav-link[aria-current="page"]',
			),
		);
		expect(activeLinks.map((link) => link.textContent)).toEqual([
			'nav-dashboard-overview',
		]);

		rerender(
			<AppShell mode="authed" pathname="/staff/jobs/index">
				content
			</AppShell>,
		);
		activeLinks = Array.from(
			container.querySelectorAll(
				'.app-shell-secondary-nav-link[aria-current="page"]',
			),
		);
		expect(activeLinks.map((link) => link.textContent)).toEqual([
			'nav-staff-jobs-queue',
		]);
	});

	test('only the status row of the current tenant filter announces aria-current', () => {
		render(
			<AppShell
				mode="authed"
				pathname="/staff/tenants"
				search={{ status: 'suspended' }}
			>
				content
			</AppShell>,
		);

		const currentRows = Array.from(
			document.querySelectorAll(
				'.app-shell-secondary-nav-link[aria-current="page"]',
			),
		);
		expect(currentRows.map((row) => row.textContent)).toEqual([
			'nav-tenants-suspended',
		]);
	});

	test('dead-letter does not leave the queue row announced as the current page', () => {
		render(
			<AppShell mode="authed" pathname="/staff/jobs/dead-letter">
				content
			</AppShell>,
		);

		const currentRows = Array.from(
			document.querySelectorAll(
				'.app-shell-secondary-nav-link[aria-current="page"]',
			),
		);
		expect(currentRows.map((row) => row.textContent)).toEqual([
			'nav-staff-jobs-dead-letter',
		]);
		expect(
			screen
				.getByRole('link', { name: 'nav-staff-jobs-queue' })
				.getAttribute('aria-current'),
		).toBeNull();
	});

	test('every navigable panel row disables the router prefix match that duplicates aria-current', () => {
		const { container } = render(
			<AppShell mode="authed" pathname="/staff/jobs/dead-letter">
				content
			</AppShell>,
		);

		const navLinks = Array.from(
			container.querySelectorAll(
				'.app-shell-rail-link, .app-shell-secondary-nav-link',
			),
		);
		expect(navLinks.length).toBeGreaterThan(0);
		expect(
			navLinks.every(
				(link) => link.getAttribute('data-active-options-exact') === 'true',
			),
		).toBe(true);
	});

	test('collapsing the panel persists the preference and the label follows', () => {
		const { rerender } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		fireEvent.click(
			screen.getByRole('button', { name: 'collapse-navigation-panel' }),
		);

		expect(window.localStorage.getItem(SIDEBAR_OPEN_STORAGE_KEY)).toBe('false');
		// The loading view of the next sign-in reads it from `<html>`.
		expect(document.documentElement.dataset.sidebarOpen).toBe('false');
		expect(
			screen.getByRole('button', { name: 'expand-navigation-panel' }),
		).toBeTruthy();

		rerender(
			<AppShell mode="authed" pathname="/staff/tenants">
				content
			</AppShell>,
		);
		expect(
			screen.getByRole('button', { name: 'expand-navigation-panel' }),
		).toBeTruthy();
		expect(
			screen.getByTestId('app-shell-secondary-panel').hasAttribute('inert'),
		).toBe(true);
	});
});

describe('AppShell secondary-panel status links preserve the toolbar search state (r3-tenants-F5)', () => {
	beforeEach(() => {
		mocks.isDesktop = true;
		resetUiStore();
	});

	afterEach(() => {
		cleanup();
		mocks.linkPrevSearch = {};
	});

	test('a panel status link keeps q/sort/size and sets (or clears) only status', () => {
		mocks.linkPrevSearch = {
			q: 'ac',
			sortId: 'name',
			size: 50,
			status: 'suspended',
		};

		render(
			<AppShell
				mode="authed"
				pathname="/staff/tenants"
				search={{ status: 'suspended' }}
			>
				content
			</AppShell>,
		);

		const activeLink = screen.getByRole('link', { name: 'nav-tenants-active' });
		const search = JSON.parse(activeLink.getAttribute('data-search') ?? '{}');
		expect(search).toMatchObject({ q: 'ac', sortId: 'name', size: 50 });
		expect(search.status).toBe('active');
		expect(search.cursor).toBeUndefined();
		// Another view of the list, not a filter: it opens at its top.
		expect(activeLink.getAttribute('data-reset-scroll')).toBe('true');

		const allLink = screen.getByRole('link', { name: 'nav-tenants-all' });
		const allSearch = JSON.parse(allLink.getAttribute('data-search') ?? '{}');
		expect(allSearch).toMatchObject({ q: 'ac', sortId: 'name', size: 50 });
		expect(allSearch.status).toBeUndefined();
	});
});

describe('AppShell needs-reconnect banner mount point', () => {
	beforeEach(() => {
		mocks.isDesktop = true;
		resetUiStore();
	});

	afterEach(() => {
		cleanup();
	});

	test('mounts above main on tenant surfaces when a workspace is resolved', () => {
		mocks.workspaceTenantId = 't-1';

		render(
			<AppShell mode="authed" pathname="/tenant/settings/integrations">
				content
			</AppShell>,
		);

		const banner = screen.getByTestId('needs-reconnect-banner-stub');
		expect(
			banner.nextElementSibling?.classList.contains('app-shell-main'),
		).toBe(true);
	});

	test('renders no banner before a workspace tenant is resolved', () => {
		mocks.workspaceTenantId = null;

		render(
			<AppShell mode="authed" pathname="/tenant/settings/integrations">
				content
			</AppShell>,
		);

		expect(screen.queryByTestId('needs-reconnect-banner-stub')).toBeNull();
	});

	test('renders no banner on staff surfaces', () => {
		mocks.workspaceTenantId = 't-1';

		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		expect(screen.queryByTestId('needs-reconnect-banner-stub')).toBeNull();
	});

	test('disables the tenant-scope picker fetch on staff surfaces', () => {
		mocks.workspaceTenantId = 't-1';

		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		// The picker request carries only the tenant session token; letting it
		// run on a staff surface sends an unauthenticated 401 that the central
		// backstop answers with a full logout.
		expect(mocks.workspacePickerEnabled).toBe(false);
	});

	test('enables the tenant-scope picker fetch on tenant surfaces', () => {
		mocks.workspaceTenantId = 't-1';

		render(
			<AppShell mode="authed" pathname="/tenant/settings/integrations">
				content
			</AppShell>,
		);

		expect(mocks.workspacePickerEnabled).toBe(true);
	});
});

// PROOF (C3 root cause): the mass front-e2e failure was the shared authed
// shell firing the tenant-scoped `tenants-for-picker` request on STAFF
// surfaces, where no tenant session token exists — the resulting 401 tripped
// the central logged-out-on-401 backstop. Unlike the capture-stub tests
// above (which assert the `enabled` ARGUMENT the shell passes), this suite
// swaps the hook mock for the REAL `useResolvedWorkspaceTenantId` and counts
// calls on a faked client, so it fails if the request goes out by ANY path.
describe('AppShell issues no tenants-for-picker request on staff surfaces', () => {
	let queryClient: QueryClient;

	const renderShellUnderQueryClient = (pathname: string) =>
		render(
			<AppShell mode="authed" pathname={pathname}>
				content
			</AppShell>,
			{
				wrapper: ({ children }: { children: ReactNode }) => (
					<QueryClientProvider client={queryClient}>
						{children}
					</QueryClientProvider>
				),
			},
		);

	beforeEach(() => {
		mocks.isDesktop = true;
		mocks.useRealWorkspaceHook = true;
		window.localStorage.clear();
		resetUiStore();
		mocks.pickerGetCallCount = 0;
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
	});

	afterEach(() => {
		cleanup();
		mocks.useRealWorkspaceHook = false;
		queryClient.clear();
	});

	test('staff surface: the picker endpoint is never fetched', async () => {
		renderShellUnderQueryClient(LIST_ROUTE);

		// Flush scheduling so a regressed fetch would be counted by now:
		// with `enabled: false` TanStack Query never even starts one.
		await act(async () => {});

		expect(mocks.pickerGetCallCount).toBe(0);
	});

	test('tenant surface: the picker endpoint is fetched exactly once', async () => {
		renderShellUnderQueryClient('/tenant/settings/integrations');

		await waitFor(() => expect(mocks.pickerGetCallCount).toBe(1));
	});
});

describe('AppShell page-owned secondary panel', () => {
	const defaultMatches = mocks.matches;

	beforeEach(() => {
		mocks.isDesktop = true;
		window.localStorage.clear();
		resetUiStore();
		mocks.matches = [
			{
				pathname: LIST_ROUTE,
				params: {},
				staticData: { crumbs: 'shell' as const, pageOwnsSecondaryPanel: true },
			},
		];
	});

	afterEach(() => {
		mocks.matches = defaultMatches;
		cleanup();
	});

	test('the page owns the panel; the section links stand in until its slot fills', () => {
		const { container } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		// The slot is empty here: the links show in its place.
		const slot = container.querySelector('#app-shell-page-panel');
		expect(
			within(screen.getByRole('navigation', { name: 'nav-secondary' }))
				.getAllByRole('link')
				.map((link) => link.getAttribute('href')),
		).toEqual([
			'/staff/staff-users',
			'/staff/invitations',
			'/staff/roles',
			'/staff/audit-logs',
		]);
		expect(slot?.previousElementSibling?.tagName).toBe('H2');

		// The panel keeps an accessible name, just not a visible second title.
		const heading = screen.getByRole('heading', { level: 2 });
		// #2291 M4: the panel heading names the page, not the broader module.
		expect(heading.textContent).toBe('nav-staff-all-users');
		expect(heading.className).toContain('sr-only');

		// The page's portal slot is the panel's scroller.
		expect(
			container.querySelector('#app-shell-page-panel')?.className,
		).toContain('app-shell-page-panel');
	});

	test('the stand-in links leave the page once its own panel is there', async () => {
		const ownedMatches = mocks.matches;
		const pageGroups = [
			{
				key: 'team',
				title: 'Team',
				entries: [
					{
						key: 'staff',
						label: 'Staff members',
						icon: null,
						active: true,
						onClick: vi.fn<() => void>(),
					},
				],
			},
		];
		const shellWith = (pathname: string, content: ReactNode) => (
			<AppShell mode="authed" pathname={pathname}>
				{content}
			</AppShell>
		);
		const page = (
			<ListFilterPanel groups={pageGroups} targetId="app-shell-page-panel" />
		);
		const readPanel = () => {
			const panel = screen.getByTestId('app-shell-secondary-panel');
			return {
				headers: panel.querySelectorAll('.app-shell-secondary-header').length,
				links: within(panel).queryAllByRole('link').length,
				pageEntries: within(panel).queryAllByRole('button').length,
				current: panel.querySelectorAll('[aria-current="page"]').length,
			};
		};
		const standIn = { headers: 1, links: 4, pageEntries: 0, current: 1 };
		const owned = { headers: 0, links: 0, pageEntries: 1, current: 1 };

		// From a page without a panel of its own, to a list still loading.
		mocks.matches = defaultMatches;
		const { rerender } = render(shellWith('/staff/dashboard', null));
		mocks.matches = ownedMatches;
		rerender(shellWith(LIST_ROUTE, null));
		expect(readPanel()).toEqual(standIn);

		rerender(shellWith(LIST_ROUTE, page));
		await waitFor(() => expect(readPanel()).toEqual(owned));

		// The next list is loading: its links come back, then leave again.
		rerender(shellWith('/staff/invitations', null));
		await waitFor(() => expect(readPanel()).toEqual(standIn));
		rerender(shellWith('/staff/invitations', page));
		await waitFor(() => expect(readPanel()).toEqual(owned));
	});

	test('a page nested in a section lights the row of that section', () => {
		const { container } = render(
			<AppShell mode="authed" pathname="/staff/roles/r-1/users">
				content
			</AppShell>,
		);

		expect(
			Array.from(
				container.querySelectorAll(
					'.app-shell-secondary-nav [aria-current="page"]',
				),
			).map((link) => link.getAttribute('href')),
		).toEqual(['/staff/roles']);
	});
});
