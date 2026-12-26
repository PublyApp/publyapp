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
	router: {
		subscribe: () => () => {},
		navigate: vi.fn<() => void>(),
		history: {
			go: vi.fn<(delta: number) => void>(),
			location: { state: { __TSR_index: 0 } },
		},
	},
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
	useCanGoBack: () => true,
	useRouter: () => mocks.router,
}));

vi.mock('~/server/panel-state', () => ({}));

vi.mock('./user-menu', () => ({
	AppShellUserMenu: () =>
		createElement('div', { 'data-testid': 'app-shell-user-menu-stub' }),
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

import { ListFilterPanel } from '~/components/list/filter-panel';
import { PanelStateProvider } from '~/lib/navigation/panel-state';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';

import { AppShell } from './app-shell';

const DEFAULT_MATCHES = mocks.matches;
const LIST_ROUTE = '/staff/staff-users';
const DETAIL_ROUTE = '/staff/staff-users/u-1';
const DETAIL_ROUTE_OTHER = '/staff/invitations/i-1';

const renderShell = (pathname: string, initialOpen = true) => {
	const view = (path: string) => (
		<PanelStateProvider initialOpen={initialOpen}>
			<AppShell mode="authed" pathname={path}>
				content
			</AppShell>
		</PanelStateProvider>
	);
	const result = render(view(pathname));

	return {
		...result,
		rerenderAt: (path: string) => result.rerender(view(path)),
	};
};

/** The drawer leaves with an animation: it is closing once it says so. */
const isDrawerClosing = () =>
	screen.queryByRole('dialog')?.hasAttribute('data-closed') ?? true;

const panelToggle = () =>
	screen.getByRole('button', { name: 'navigation-panel' });

const isPanelOpen = () =>
	panelToggle().getAttribute('aria-expanded') === 'true';

describe('AppShell secondary-panel toggle', () => {
	beforeEach(() => {
		window.localStorage.clear();
		document.cookie = 'publyapp-panel=; Path=/; Max-Age=0';
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	test('list route: the toggle is there and the panel is open by default', () => {
		renderShell(LIST_ROUTE);

		const workspace = screen.getByTestId('app-shell-shell');
		const panel = screen.getByTestId('app-shell-secondary-panel');
		expect(isPanelOpen()).toBe(true);
		expect(workspace.getAttribute('data-has-secondary-panel')).toBe('true');
		expect(workspace.getAttribute('data-panel-open')).toBe('true');
		expect(panel.className).not.toContain('invisible');
	});

	test('list route to detail route preserves the panel state without flipping', () => {
		const { rerenderAt } = renderShell(LIST_ROUTE);

		expect(isPanelOpen()).toBe(true);
		expect(screen.getByTestId('app-shell-secondary-panel')).toBeTruthy();

		rerenderAt(DETAIL_ROUTE);

		expect(isPanelOpen()).toBe(true);
		expect(screen.getByTestId('app-shell-secondary-panel')).toBeTruthy();
	});

	test('clicking the toggle on a detail route closes the panel and writes the cookie', () => {
		renderShell(DETAIL_ROUTE);

		fireEvent.click(panelToggle());

		const workspace = screen.getByTestId('app-shell-shell');
		const panel = screen.getByTestId('app-shell-secondary-panel');
		expect(workspace.getAttribute('data-panel-open')).toBe('false');
		expect(panel.className).toContain('invisible');
		expect(isPanelOpen()).toBe(false);
		expect(document.cookie).toContain('publyapp-panel=closed');

		fireEvent.click(panelToggle());
		expect(isPanelOpen()).toBe(true);
		expect(document.cookie).toContain('publyapp-panel=open');
	});

	test('the choice carries over when navigating between detail routes', () => {
		const { rerenderAt } = renderShell(DETAIL_ROUTE);

		fireEvent.click(panelToggle());
		expect(isPanelOpen()).toBe(false);

		rerenderAt(DETAIL_ROUTE_OTHER);

		expect(isPanelOpen()).toBe(false);
		expect(screen.getByTestId('app-shell-secondary-panel').className).toContain(
			'invisible',
		);
	});

	test('a closed panel read from the request is closed on the FIRST render', () => {
		renderShell(DETAIL_ROUTE, false);

		expect(isPanelOpen()).toBe(false);
		expect(screen.getByTestId('app-shell-secondary-panel').className).toContain(
			'invisible',
		);
	});

	test('the old browser value is read once, moved to the cookie and removed', async () => {
		window.localStorage.setItem('publyapp:sidebar-open', 'false');

		renderShell(DETAIL_ROUTE);

		await waitFor(() => expect(isPanelOpen()).toBe(false));
		expect(document.cookie).toContain('publyapp-panel=closed');
		expect(window.localStorage.getItem('publyapp:sidebar-open')).toBeNull();
	});

	test('the old browser value never overrides a cookie that is already there', () => {
		document.cookie = 'publyapp-panel=open; Path=/';
		window.localStorage.setItem('publyapp:sidebar-open', 'false');

		renderShell(DETAIL_ROUTE);

		expect(isPanelOpen()).toBe(true);
		expect(document.cookie).toContain('publyapp-panel=open');
		expect(window.localStorage.getItem('publyapp:sidebar-open')).toBeNull();
	});

	test('the old browser value stays when the cookie cannot be written', () => {
		vi.spyOn(document, 'cookie', 'set').mockImplementation(() => undefined);
		window.localStorage.setItem('publyapp:sidebar-open', 'false');

		renderShell(DETAIL_ROUTE);

		expect(window.localStorage.getItem('publyapp:sidebar-open')).toBe('false');
	});

	test('a page without a side panel has no toggle and no panel', () => {
		renderShell('/nowhere');

		expect(
			screen.queryByRole('button', { name: 'navigation-panel' }),
		).toBeNull();
		expect(screen.queryByTestId('app-shell-secondary-panel')).toBeNull();
	});
});

describe('AppShell navigation reality (no dead links, no fabricated data)', () => {
	beforeEach(() => {
		window.localStorage.clear();
	});

	afterEach(() => {
		mocks.matches = DEFAULT_MATCHES;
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
			container.querySelectorAll('[data-rail-item][aria-current="page"]'),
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
				'[data-testid="app-shell-secondary-panel"] a[aria-current="page"]',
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
		expect(
			container.querySelectorAll('[data-testid="app-shell-rail"] > *'),
		).toHaveLength(4);
	});

	test('no secondary-nav item ever renders a count badge', () => {
		const { container } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		expect(
			container.querySelector(
				'[data-testid="app-shell-secondary-panel"] span.tabular-nums',
			),
		).toBeNull();
	});

	test('the menu button opens the shared drawer with the same rail and panel entries', () => {
		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		const toggle = screen.getByRole('button', { name: 'nav-open-menu' });
		expect(screen.queryByRole('dialog')).toBeNull();

		fireEvent.click(toggle);

		const drawer = screen.getByRole('dialog', {
			name: 'nav-mobile-drawer-title',
		});
		const drawerRailItemIds = Array.from(
			drawer.querySelectorAll('[data-rail-item]'),
		).map((el) => el.getAttribute('data-rail-item'));
		expect(drawerRailItemIds).toEqual([
			'dashboard',
			'tenants',
			'staff',
			'jobs',
		]);
		// The panel's links are the frame's own: one source for the entries.
		const hrefsIn = (root: Element) =>
			Array.from(root.querySelectorAll('nav a')).map((a) =>
				a.getAttribute('href'),
			);
		const framePanel = screen.getByTestId('app-shell-secondary-panel');
		expect(hrefsIn(drawer)).toEqual(
			expect.arrayContaining(hrefsIn(framePanel)),
		);
		expect(
			within(drawer).getByRole('link', { name: 'nav-staff' }),
		).toBeTruthy();
		// One slot for a page's panel in the document, and it is the frame's.
		expect(document.querySelectorAll('#app-shell-page-panel')).toHaveLength(1);
	});

	test('a tap on an entry closes the drawer', async () => {
		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		fireEvent.click(screen.getByRole('button', { name: 'nav-open-menu' }));
		fireEvent.click(
			within(screen.getByRole('dialog')).getByRole('link', {
				name: 'nav-tenants',
			}),
		);

		await waitFor(() => expect(isDrawerClosing()).toBe(true));
	});

	test('a navigation closes the open mobile drawer', async () => {
		const { rerender } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);

		fireEvent.click(screen.getByRole('button', { name: 'nav-open-menu' }));
		expect(screen.getByRole('dialog')).toBeTruthy();

		rerender(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		await waitFor(() => expect(isDrawerClosing()).toBe(true));
	});

	test('the drawer shows each rail entry with its name beside the icon; the wide rail stays icons only', () => {
		render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);
		const rail = screen.getByTestId('app-shell-rail');
		expect(within(rail).queryByText('nav-dashboard')).toBeNull();

		fireEvent.click(screen.getByRole('button', { name: 'nav-open-menu' }));

		const drawer = screen.getByRole('dialog');
		for (const name of [
			'nav-dashboard',
			'nav-tenants',
			'nav-staff',
			'nav-staff-jobs',
		]) {
			const entry = within(drawer).getByRole('link', { name });
			// Visible text, not only an accessible name.
			expect(entry.textContent).toBe(name);
		}
	});

	test('a detail page has the back arrow and a menu button on the right; a list has neither', () => {
		const { rerender } = render(
			<AppShell mode="authed" pathname={LIST_ROUTE}>
				content
			</AppShell>,
		);
		expect(screen.queryByRole('button', { name: 'back' })).toBeNull();
		expect(screen.queryByTestId('app-shell-detail-menu')).toBeNull();

		mocks.matches = [
			{
				pathname: DETAIL_ROUTE,
				params: { userId: 'u-1' },
				staticData: { crumbs: 'shell' as const },
			},
		];
		rerender(
			<AppShell mode="authed" pathname={DETAIL_ROUTE}>
				content
			</AppShell>,
		);

		expect(screen.getByRole('button', { name: 'back' })).toBeTruthy();
		fireEvent.click(screen.getByTestId('app-shell-detail-menu'));
		expect(screen.getByRole('dialog')).toBeTruthy();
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
		window.localStorage.clear();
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
				'[data-testid="app-shell-secondary-panel"] a[aria-current="page"]',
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
				'[data-testid="app-shell-secondary-panel"] a[aria-current="page"]',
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
				'[data-testid="app-shell-secondary-panel"] a[aria-current="page"]',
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
				'[data-testid="app-shell-secondary-panel"] a[aria-current="page"]',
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
				'[data-testid="app-shell-secondary-panel"] a[aria-current="page"]',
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
				'[data-rail-item], [data-testid="app-shell-secondary-panel"] a',
			),
		);
		expect(navLinks.length).toBeGreaterThan(0);
		expect(
			navLinks.every(
				(link) => link.getAttribute('data-active-options-exact') === 'true',
			),
		).toBe(true);
	});

	test('collapsing the panel keeps it closed on the next page', () => {
		const { rerenderAt } = renderShell(LIST_ROUTE);

		fireEvent.click(panelToggle());
		expect(isPanelOpen()).toBe(false);

		rerenderAt('/staff/tenants');
		expect(isPanelOpen()).toBe(false);
		expect(screen.getByTestId('app-shell-secondary-panel').className).toContain(
			'invisible',
		);
	});
});

describe('AppShell secondary-panel status links preserve the toolbar search state (r3-tenants-F5)', () => {
	beforeEach(() => {});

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
	beforeEach(() => {});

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
		mocks.useRealWorkspaceHook = true;
		window.localStorage.clear();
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
		window.localStorage.clear();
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
			within(screen.getByRole('navigation', { name: 'nav-staff-all-users' }))
				.getAllByRole('link')
				.map((link) => link.getAttribute('href')),
		).toEqual([
			'/staff/staff-users',
			'/staff/invitations',
			'/staff/roles',
			'/staff/audit-logs',
		]);
		expect(slot).toBeTruthy();

		// The stand-in group is named after the section.
		expect(
			within(screen.getByRole('group')).getByText('nav-staff').tagName,
		).toBe('SPAN');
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
				headers: within(panel).queryAllByRole('group', { name: 'nav-staff' })
					.length,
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
					'[data-testid="app-shell-secondary-panel"] [aria-current="page"]',
				),
			).map((link) => link.getAttribute('href')),
		).toEqual(['/staff/roles']);
	});
});
