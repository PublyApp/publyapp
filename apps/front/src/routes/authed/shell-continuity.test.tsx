import type { useNavigate } from '@tanstack/react-router';
/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';

type ShellTestMatch = {
	_notFound?: boolean;
	params: Record<string, unknown>;
	pathname: string;
	routeId: string;
	search?: Record<string, unknown>;
	staticData: { crumbs: 'shell' };
};

const mocks = vi.hoisted(() => ({
	location: {
		pathname: '/staff',
		search: {},
		searchStr: '',
	},
	resolvedLocation: {
		pathname: '/staff',
		search: {},
		searchStr: '',
	},
	matchedPathname: '/staff',
	notFound: false,
	isHydrated: true,
	navigate: vi.fn<ReturnType<typeof useNavigate>>(),
	outletPhase: 'loading' as 'loading' | 'settled',
	sessionQueryState: {
		data: 'staff' as string | null | undefined,
		error: undefined as unknown,
		status: 'success' as 'error' | 'pending' | 'success',
	},
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryErrorResetBoundary: () => ({ reset: vi.fn<() => void>() }),
	// The entity crumb (`lib/query/entity-crumb-query`) still reads through it.
	useQuery: () => mocks.sessionQueryState,
}));

vi.mock('~/lib/query/surface-session', () => ({
	authSurfaceApi: {
		surfaceRedirectCode: { useQuery: () => mocks.sessionQueryState },
	},
}));

// AppShell resolves the tenant from the workspace picker; this suite exercises
// shell continuity, not tenant selection, so keep the resolver inert.
vi.mock('~/lib/query/tenants-for-picker', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/tenants-for-picker')>();

	return {
		...actual,
		useResolvedWorkspaceTenant: () => null,
		useResolvedWorkspaceTenantId: () => null,
	};
});

vi.mock('@tanstack/react-router', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('@tanstack/react-router')>();

	return {
		...actual,
		useRouter: () => ({
			invalidate: vi.fn<() => Promise<void>>(),
			history: { location: { state: { __TSR_index: 0 } } },
		}),
		Link: ({ children, ...props }: React.ComponentProps<'a'>) => (
			<a {...props}>{children}</a>
		),
		Outlet: () =>
			mocks.outletPhase === 'loading' ? (
				<div data-testid="route-loading-content" />
			) : (
				<div data-testid="route-settled-content" />
			),
		useLocation: (opts?: {
			select?: (location: typeof mocks.location) => string;
		}) => (opts?.select ? opts.select(mocks.location) : mocks.location),
		useNavigate: () => mocks.navigate,
		useMatches: <T = ShellTestMatch[],>(opts?: {
			select?: (matches: ShellTestMatch[]) => T;
		}): T => {
			// `staticData`/`params` are only consumed by the app-shell's
			// breadcrumb trail derivation (`deriveBreadcrumbTrail`) — this
			// suite is about shell/outlet continuity, not breadcrumb content,
			// so `'shell'` (no tail) is the correct, harmless default here.
			let matches: ShellTestMatch[];
			if (mocks.matchedPathname.startsWith('/staff')) {
				matches = [
					{
						routeId: '/_authed-layout',
						pathname: '/',
						params: {},
						staticData: { crumbs: 'shell' },
					},
					{
						_notFound: mocks.notFound,
						routeId: '/_authed-layout/staff',
						pathname: mocks.matchedPathname,
						search: mocks.location.search,
						params: {},
						staticData: { crumbs: 'shell' },
					},
				];
			} else if (mocks.matchedPathname.startsWith('/tenant')) {
				matches = [
					{
						routeId: '/_authed-layout',
						pathname: '/',
						params: {},
						staticData: { crumbs: 'shell' },
					},
					{
						routeId: '/_authed-layout/tenant',
						pathname: '/tenant',
						search: mocks.location.search,
						params: {},
						staticData: { crumbs: 'shell' },
					},
					{
						routeId: '/_authed-layout/tenant/account',
						pathname: mocks.matchedPathname,
						search: mocks.location.search,
						params: {},
						staticData: { crumbs: 'shell' },
					},
				];
			} else {
				matches = [
					{
						routeId: mocks.matchedPathname,
						pathname: mocks.matchedPathname,
						search: mocks.location.search,
						params: {},
						staticData: { crumbs: 'shell' },
					},
				];
			}

			return opts?.select ? opts.select(matches) : (matches as T);
		},
		useRouterState: ({ select }: { select: (state: unknown) => void }) =>
			select({
				location: mocks.location,
				resolvedLocation: mocks.resolvedLocation,
			}),
	};
});

vi.mock('react-i18next', async (importOriginal) => {
	const actual = await importOriginal<typeof import('react-i18next')>();

	return {
		...actual,
		useTranslation: () => ({ t: (key: string) => key }),
	};
});

// The mocked `useQuery` above feeds every query the same non-permissions
// state, so the real facade would see a "ready" payload with no `can`. Rail
// filtering is out of scope here (covered in route-metadata.test.tsx).
vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({ status: 'pending', can: () => false }),
}));

vi.mock('~/lib/hooks/use-hydrated', () => ({
	useHydrated: () => mocks.isHydrated,
}));

vi.mock('~/components/app-shell/user-menu', () => ({
	AppShellUserMenu: () => <div data-testid="user-menu-stub" />,
}));

vi.mock('~/layouts/auth-layout', () => ({
	AuthLayout: ({ children }: { children: React.ReactNode }) => (
		<div data-testid="auth-layout-stub">{children}</div>
	),
}));

vi.mock('~/layouts/marketing-layout', () => ({
	MarketingLayout: ({ children }: { children: React.ReactNode }) => (
		<div data-testid="marketing-layout-stub">{children}</div>
	),
}));

import { SESSION_TOKEN_COOKIE_KEY } from '@org/shared-ts/lib/constants';

import { RootNotFound, RoutedShell } from '../__root';
import { Route as StaffIndexRoute } from './staff';

const RouteContent = () =>
	mocks.outletPhase === 'loading' ? (
		<div data-testid="route-loading-content" />
	) : (
		<div data-testid="route-settled-content" />
	);

const setStaffSessionCookie = () => {
	// oxlint-disable-next-line unicorn/no-document-cookie -- the component reads the real browser cookie jar via document.cookie; the test must seed that exact source.
	document.cookie = `${SESSION_TOKEN_COOKIE_KEY}=s:staff-token; path=/`;
};

const clearSessionCookie = () => {
	// oxlint-disable-next-line unicorn/no-document-cookie -- same source as above; clear it between tests.
	document.cookie = `${SESSION_TOKEN_COOKIE_KEY}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
};

afterEach(() => {
	cleanup();
	clearSessionCookie();
	mocks.location = {
		pathname: '/staff',
		search: {},
		searchStr: '',
	};
	mocks.resolvedLocation = {
		pathname: '/staff',
		search: {},
		searchStr: '',
	};
	mocks.matchedPathname = '/staff';
	mocks.notFound = false;
	mocks.isHydrated = true;
	mocks.navigate.mockReset();
	mocks.outletPhase = 'loading';
	mocks.sessionQueryState = {
		data: 'staff',
		error: undefined,
		status: 'success',
	};
});

describe('authenticated shell continuity', () => {
	test('an unknown /staff/x path keeps the app shell and paints the 404 inside it', () => {
		mocks.location = {
			pathname: '/staff/this-route-does-not-exist',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		// The pathless authed layout matches an unknown path under /staff; its
		// deepest match does not consume the URL, which is exactly the bubble
		// the root not-found takes over.
		mocks.matchedPathname = '/staff';
		mocks.notFound = true;
		setStaffSessionCookie();

		render(
			<RoutedShell>
				<RootNotFound />
			</RoutedShell>,
		);

		expect(screen.getByTestId('app-shell-shell')).toBeTruthy();
		expect(screen.getByTestId('app-shell-topbar')).toBeTruthy();
		expect(screen.getByTestId('app-shell-rail')).toBeTruthy();
		expect(screen.getByTestId('view-404')).toBeTruthy();
		// Embedded inside the shell's page frame, not the full-viewport main.
		expect(screen.getByTestId('view-404').tagName).toBe('DIV');
		expect(screen.queryByTestId('marketing-layout-stub')).toBeNull();
	});

	test('an unknown /staff/x path renders the public marketing 404 for a signed-out visitor', () => {
		mocks.location = {
			pathname: '/staff/this-route-does-not-exist',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		mocks.matchedPathname = '/staff';
		mocks.notFound = true;

		render(
			<RoutedShell>
				<RootNotFound />
			</RoutedShell>,
		);

		expect(screen.getByTestId('marketing-layout-stub')).toBeTruthy();
		expect(screen.queryByTestId('neutral-authed-shell')).toBeNull();
		expect(screen.queryByTestId('app-shell-shell')).toBeNull();
		expect(screen.getByTestId('view-404').tagName).toBe('MAIN');
	});

	test('holds neutral shell geometry before hydration without identity or navigation', () => {
		mocks.location = {
			pathname: '/staff/roles',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		mocks.matchedPathname = '/staff/roles';
		mocks.isHydrated = false;

		render(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		const shell = screen.getByTestId('neutral-authed-shell');
		const panel = shell.querySelector('[data-slot="app-shell-panel"]');
		expect(panel).toBeTruthy();
		expect(panel?.className).not.toContain('invisible');
		expect(shell.getAttribute('aria-hidden')).toBe('true');
		expect(shell.hasAttribute('inert')).toBe(true);
		expect(screen.getByTestId('neutral-authed-shell-rail')).toBeTruthy();
		expect(screen.getByTestId('neutral-authed-shell-topbar')).toBeTruthy();
		expect(screen.getByTestId('route-loading-content')).toBeTruthy();
		expect(screen.queryByTestId('app-shell-shell')).toBeNull();
		expect(screen.queryByTestId('app-shell-rail')).toBeNull();
		expect(screen.queryByTestId('app-shell-topbar')).toBeNull();
		expect(screen.queryByTestId('user-menu-stub')).toBeNull();
		expect(shell.querySelector('a')).toBeNull();
		expect(shell.querySelector('nav')).toBeNull();
		expect(shell.textContent).toBe('');
	});

	test.each([
		'/staff',
		'/staff/dashboard',
		'/staff/tenants',
		'/staff/staff-users',
		'/staff/jobs',
		'/tenant/account',
		'/tenant/posts',
	])(
		'the loading frame of %s has the regions and entries of the page',
		(pathname) => {
			mocks.location = { pathname, search: {}, searchStr: '' };
			mocks.resolvedLocation = mocks.location;
			mocks.matchedPathname = pathname;
			mocks.isHydrated = false;

			const readFrame = () => {
				const shell = document.querySelector('[data-slot="app-shell"]');
				const panel = shell?.querySelector('[data-slot="app-shell-panel"]');
				return {
					hasPanel: panel !== null && panel !== undefined,
					isPanelOpen: !panel?.className.includes('invisible'),
					// The rail: its home mark, then one box per entry.
					railEntries: shell?.querySelector('[data-slot="app-shell-rail"]')
						?.childElementCount,
					// The panel: one group, its title, then one box per entry.
					panelEntries: panel?.querySelectorAll(':scope > div > *').length,
				};
			};
			const view = render(
				<RoutedShell>
					<RouteContent />
				</RoutedShell>,
			);
			expect(screen.getByTestId('neutral-authed-shell')).toBeTruthy();
			const loadingFrame = readFrame();

			mocks.isHydrated = true;
			// A redirect-only address commits the page it leads to.
			mocks.matchedPathname =
				pathname === '/staff' ? '/staff/dashboard' : pathname;
			view.rerender(
				<RoutedShell>
					<RouteContent />
				</RoutedShell>,
			);

			expect(screen.getByTestId('app-shell-shell')).toBeTruthy();
			expect(loadingFrame).toEqual(readFrame());
			expect(loadingFrame.railEntries).toBeGreaterThan(0);
		},
	);

	test('keeps hydrated chrome neutral until session validation succeeds', () => {
		mocks.location = {
			pathname: '/staff/staff-users',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		mocks.matchedPathname = '/staff/staff-users';
		mocks.sessionQueryState = {
			data: undefined,
			error: undefined,
			status: 'pending',
		};

		const view = render(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('neutral-authed-shell')).toBeTruthy();
		expect(screen.queryByTestId('app-shell-shell')).toBeNull();

		mocks.sessionQueryState = {
			data: undefined,
			error: { responseStatusCode: 401, status: 401 },
			status: 'error',
		};
		view.rerender(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('neutral-authed-shell')).toBeTruthy();
		expect(screen.queryByTestId('app-shell-shell')).toBeNull();

		mocks.sessionQueryState = {
			data: 'staff',
			error: undefined,
			status: 'success',
		};
		view.rerender(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('app-shell-shell')).toBeTruthy();
		expect(screen.queryByTestId('neutral-authed-shell')).toBeNull();
	});

	test('exposes non-403 session recovery outside the inert shell and lets keyboard Retry run', async () => {
		mocks.location = {
			pathname: '/staff/staff-users',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		mocks.matchedPathname = '/staff/staff-users';
		mocks.sessionQueryState = {
			data: undefined,
			error: { responseStatusCode: 500, status: 500 },
			status: 'error',
		};
		const retry = vi.fn<() => void>();
		const user = userEvent.setup();

		render(
			<RoutedShell>
				<button type="button" onClick={retry}>
					Retry
				</button>
			</RoutedShell>,
		);

		const retryButton = screen.getByRole('button', { name: 'Retry' });
		expect(screen.queryByTestId('neutral-authed-shell')).toBeNull();
		const recovery = screen.getByTestId('neutral-authed-recovery');
		// The regions keep their place, empty: no bone claims a load in progress.
		expect(
			recovery.querySelector('[data-slot="app-shell-panel"]'),
		).toBeTruthy();
		const rail = screen.getByTestId('neutral-authed-shell-rail');
		expect(rail.hidden).toBe(false);
		expect(rail.childElementCount).toBe(0);

		await user.tab();
		expect(document.activeElement).toBe(retryButton);
		await user.keyboard('{Enter}');
		expect(retry).toHaveBeenCalledTimes(1);
	});

	test('keeps the real app shell node while pending content settles and the staff index redirects', () => {
		const { rerender } = render(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);
		const shell = screen.getByTestId('app-shell-shell');

		expect(screen.getByTestId('route-loading-content')).toBeTruthy();

		mocks.location = {
			pathname: '/staff/staff-users',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		mocks.matchedPathname = '/staff/staff-users';
		mocks.outletPhase = 'settled';
		rerender(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('app-shell-shell')).toBe(shell);
		expect(shell.getAttribute('data-has-secondary-panel')).toBe('true');
		expect(shell.getAttribute('data-panel-open')).toBe('true');
		expect(screen.getByTestId('route-settled-content')).toBeTruthy();
	});

	test('does not switch to the auth shell before the authed outlet commits', () => {
		mocks.location = {
			pathname: '/login',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = {
			pathname: '/staff/staff-users',
			search: {},
			searchStr: '',
		};

		render(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('app-shell-shell')).toBeTruthy();
		expect(screen.queryByTestId('auth-layout-stub')).toBeNull();
	});

	test('switches to the auth shell with the committed auth match', () => {
		mocks.location = {
			pathname: '/login',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = {
			pathname: '/staff/staff-users',
			search: {},
			searchStr: '',
		};
		mocks.matchedPathname = '/login';

		render(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('auth-layout-stub')).toBeTruthy();
		expect(screen.queryByTestId('app-shell-shell')).toBeNull();
	});

	test('keeps the staff index redirect target while rendering continuous content', async () => {
		const StaffIndexRedirect = routeComponent(StaffIndexRoute);
		if (!StaffIndexRedirect) {
			throw new Error('Staff index route must have a component');
		}

		render(<StaffIndexRedirect />);

		expect(screen.getByTestId('authed-route-content-skeleton')).toBeTruthy();
		await waitFor(() => {
			expect(mocks.navigate).toHaveBeenCalledWith({
				to: '/staff/dashboard',
				replace: true,
			});
		});
	});

	test('renders the tenant portal root bare: no app shell chrome around the picker surface', () => {
		mocks.location = {
			pathname: '/tenant',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		mocks.matchedPathname = '/tenant';
		mocks.outletPhase = 'settled';

		render(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('route-settled-content')).toBeTruthy();
		expect(screen.queryByTestId('app-shell-shell')).toBeNull();
		expect(screen.queryByTestId('app-shell-rail')).toBeNull();
		expect(screen.queryByTestId('app-shell-topbar')).toBeNull();
		expect(screen.queryByTestId('neutral-authed-shell')).toBeNull();
		expect(screen.queryByTestId('user-menu-stub')).toBeNull();
	});

	test('mounts tenant child paths inside the AppShell once the session validates (round 4)', () => {
		mocks.location = {
			pathname: '/tenant/account',
			search: {},
			searchStr: '',
		};
		mocks.resolvedLocation = mocks.location;
		mocks.matchedPathname = '/tenant/account';

		// Pending session validation at a tenant CHILD path: like any staff
		// path, the neutral shell preserves the AppShell geometry until the
		// session validates — the unresolved branch inside the tenant route
		// redirects to the bare `/tenant` root, so no chrome needs to be
		// withheld from the subtree (PR #1131 round 3 finding 1 fixed at the
		// unresolved branch, not at the shell).
		mocks.sessionQueryState = {
			data: undefined,
			error: undefined,
			status: 'pending',
		};

		const view = render(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		expect(screen.getByTestId('route-loading-content')).toBeTruthy();
		expect(screen.getByTestId('neutral-authed-shell')).toBeTruthy();
		expect(screen.queryByTestId('app-shell-shell')).toBeNull();
		expect(screen.queryByTestId('user-menu-stub')).toBeNull();

		mocks.sessionQueryState = {
			data: 'tenant',
			error: undefined,
			status: 'success',
		};
		view.rerender(
			<RoutedShell>
				<RouteContent />
			</RoutedShell>,
		);

		// A validated session at a tenant child path renders the FULL AppShell
		// chrome: one <main>, the rail (whose entries come from the
		// TENANT_ROUTES metadata), the topbar, and the user menu with logout.
		const shell = screen.getByTestId('app-shell-shell');
		expect(screen.queryByTestId('neutral-authed-shell')).toBeNull();
		expect(shell.querySelectorAll('main')).toHaveLength(1);
		expect(screen.getByTestId('app-shell-rail')).toBeTruthy();
		expect(screen.getByTestId('app-shell-topbar')).toBeTruthy();
		expect(screen.getByTestId('user-menu-stub')).toBeTruthy();
		expect(screen.getByTestId('route-loading-content')).toBeTruthy();
	});
});
