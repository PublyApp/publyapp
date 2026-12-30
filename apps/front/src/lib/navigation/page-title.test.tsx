/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';

import { routeTree } from '../../routeTree.gen';
import type { CrumbSpec } from './breadcrumbs';
import { DocumentTitle } from './document-title';
import {
	composeTitle,
	derivePageTitle,
	type MatchForTitle,
} from './page-title';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => (key === 'seo-default-title' ? 'PublyApp' : `L:${key}`),
	}),
}));

type RouteLike = {
	id: string;
	fullPath: string;
	options?: {
		staticData?: MatchForTitle['staticData'];
	};
	children?: RouteLike[] | Record<string, RouteLike>;
};

/** Every route with the chain of routes from the root down to it. */
const walk = (
	route: RouteLike,
	chain: RouteLike[] = [],
	out: { route: RouteLike; chain: RouteLike[] }[] = [],
) => {
	const here = [...chain, route];
	out.push({ route, chain: here });
	const children = Array.isArray(route.children)
		? route.children
		: Object.values(route.children ?? {});
	for (const child of children) {
		walk(child, here, out);
	}

	return out;
};

// Routes that never show a page of their own: pathless layouts,
// redirect-only stubs, the health endpoint and the field-validation fixture.
const NO_LAYOUT = new Set(['__root__', '/_authed-layout']);
const NO_PAGE = new Set([
	'/staff',
	'/staff/profiles',
	'/staff/profiles/$',
	'/staff/tenant-users/details/$userId',
	'/staff/tenant-users/details/$userId/$tab',
	'/staff/tenants/$tenantId/profiles',
	'/staff/tenants/$tenantId/profiles/$',
	'/staff/tenants/$tenantId/roles/new',
	'/staff/tenants/$tenantId/users/invite',
	'/staff/tenants/$tenantId/roles/$roleId/edit',
	'/staff/tenants/$tenantId/roles/$roleId/users',
	'/field-validation',
	'/health',
]);

// Two routes may share a title only when listed here, with the reason.
const SAME_TITLE_BECAUSE = {
	'/_authed-layout/tenant/account/security':
		'the account security page and the organisation security settings are two sections that both say Security',
	'/_authed-layout/tenant/settings/security':
		'the account security page and the organisation security settings are two sections that both say Security',
	'/_authed-layout/tenant/organizations':
		'the member area and the staff area each list the organisations',
	'/_authed-layout/staff/tenants':
		'the member area and the staff area each list the organisations',
	'/_authed-layout/tenant/posts/queue':
		'the posts queue and the jobs queue are in different areas',
	'/_authed-layout/staff/jobs/':
		'the posts queue and the jobs queue are in different areas',
	'/_authed-layout/staff/dashboard':
		'the dashboard layout is drawn by its index route',
	'/_authed-layout/staff/dashboard/':
		'the dashboard layout is drawn by its index route',
	'/_authed-layout/staff/staff-users/$userId':
		'the member layout is drawn by its index route',
	'/_authed-layout/staff/staff-users/$userId/':
		'the member layout is drawn by its index route',
	'/_authed-layout/staff/tenant-users/details/$userId/general':
		'the two tabs of a user share one breadcrumb: the user',
	'/_authed-layout/staff/tenant-users/details/$userId/organizations':
		'the two tabs of a user share one breadcrumb: the user',
	'/_authed-layout/staff/tenants/$tenantId/roles/$roleId':
		'the role layout is drawn by its index route',
	'/_authed-layout/staff/tenants/$tenantId/roles/$roleId/':
		'the role layout is drawn by its index route',
	'/_authed-layout/staff/tenants/$tenantId/roles/$roleId/members':
		'the assign-members page sits under the Members tab and shares its breadcrumb',
	'/_authed-layout/staff/tenants/$tenantId/roles/$roleId/users':
		'the assign-members page sits under the Members tab and shares its breadcrumb',
} satisfies Record<string, string>;

const jsonDir = path.resolve(
	__dirname,
	'../../../../../packages/shared-ts/src/lib/i18n/json',
);
const catalogue = (locale: 'en' | 'fr', namespace: string) =>
	JSON.parse(
		readFileSync(path.join(jsonDir, `${namespace}.${locale}.json`), 'utf8'),
	) as Record<string, string>;

/** `ns:key` reads that namespace, a bare key reads `common`; a missing key is
 * recorded, never silently turned into its own name. */
const translator = (locale: 'en' | 'fr', missing: string[]) => {
	const cache = new Map<string, Record<string, string>>();
	return (key: string) => {
		const [ns, name] = key.includes(':') ? key.split(':') : ['common', key];
		const entries = cache.get(ns!) ?? catalogue(locale, ns!);
		cache.set(ns!, entries);
		const text = entries[name!];
		if (!text) {
			missing.push(`${locale}:${key}`);
		}

		return text ?? key;
	};
};

const synthetic = (fullPath: string) =>
	Object.fromEntries(
		(fullPath.match(/\$[A-Za-z0-9_]+/g) ?? []).map((segment) => [
			segment.slice(1),
			`synthetic-${segment.slice(1)}`,
		]),
	);

describe('every route has its own tab title', () => {
	createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree,
			history: createMemoryHistory(),
		}),
	);
	const pages = walk(routeTree as RouteLike).filter(
		({ route }) =>
			!NO_LAYOUT.has(route.id) &&
			!NO_PAGE.has(route.fullPath) &&
			// The marketing home page: its own head() is checked by the seo e2e.
			route.id !== '/',
	);

	const titlesIn = (locale: 'en' | 'fr') => {
		const missing: string[] = [];
		const t = translator(locale, missing);
		const titles = pages.map(({ route, chain }) => {
			const params = synthetic(route.fullPath);
			const pathname = route.fullPath.replace(
				/\$([A-Za-z0-9_]+)/g,
				(_, name: string) => params[name]!,
			);
			const matches: MatchForTitle[] = chain.map((link) => ({
				pathname,
				params,
				staticData: link.options?.staticData ?? { crumbs: 'shell' },
				status: 'success',
			}));

			const source = derivePageTitle(matches, false);
			// The item's name is the identity of its query: the same item gives the
			// same name on every page of it, two kinds of item never do.
			const name =
				source.kind === 'entity'
					? JSON.stringify(
							source.spec.query(source.params, { tenantId: 't' }).queryKey,
						)
					: undefined;

			return { id: route.id, title: composeTitle(source, t, name) };
		});

		return { titles, missing };
	};

	test('the real title rule gives every route a title that is not the bare brand', () => {
		const { titles } = titlesIn('en');

		expect(titles.length).toBeGreaterThan(60);
		expect(titles.filter(({ title }) => title === 'PublyApp')).toEqual([]);
	});

	test('every title key exists in English and French', () => {
		expect(titlesIn('en').missing).toEqual([]);
		expect(titlesIn('fr').missing).toEqual([]);
	});

	test('two routes share a title only when listed with the reason', () => {
		const byTitle = new Map<string, string[]>();
		for (const { id, title } of titlesIn('en').titles) {
			byTitle.set(title, [...(byTitle.get(title) ?? []), id]);
		}
		const clashes = [...byTitle.values()]
			.filter((ids) => ids.length > 1)
			.flatMap((ids) => ids.filter((id) => !(id in SAME_TITLE_BECAUSE)));

		expect(clashes).toEqual([]);
	});
});

const entity = (name: string | undefined, failWith?: number): CrumbSpec => ({
	kind: 'entity',
	query: () => ({
		queryKey: ['title-test', name],
		queryFn: () =>
			failWith
				? Promise.reject({ responseStatusCode: failWith })
				: Promise.resolve({ tenantId: 't1', name }),
	}),
	select: (data) => (data as { name?: string }).name,
});

const match = (
	staticData: MatchForTitle['staticData'],
	status = 'success',
): MatchForTitle => ({ pathname: '/staff/x', params: {}, staticData, status });

describe('derivePageTitle', () => {
	test('a label trail names the page by its last crumb', () => {
		expect(
			derivePageTitle(
				[
					match({
						crumbs: () => [{ kind: 'label', labelKey: 'common:members' }],
					}),
				],
				false,
			),
		).toEqual({ kind: 'label', labelKey: 'common:members' });
	});

	test('a detail page waits on the item name and falls back to its list', () => {
		const spec = entity('Acme');
		const title = derivePageTitle(
			[
				match({
					crumbs: () => [{ kind: 'label', labelKey: 'orgs' }, spec],
				}),
			],
			false,
		);

		expect(title).toMatchObject({ kind: 'entity', fallbackKey: 'orgs' });
	});

	test('a page inside an item is named by its label and the nearest item', () => {
		const org = entity('Acme');
		const role = entity('Editors');
		const title = derivePageTitle(
			[
				match({
					crumbs: () => [
						{ kind: 'label', labelKey: 'orgs' },
						org,
						{ kind: 'label', labelKey: 'roles' },
						role,
						{ kind: 'label', labelKey: 'members' },
					],
				}),
			],
			false,
		);

		expect(title).toMatchObject({
			kind: 'entity',
			spec: role,
			labelKey: 'members',
			fallbackKey: 'members',
		});
	});

	test('a route titleKey names a page without a trail; 404 and errors win', () => {
		const login = match({ crumbs: 'shell', titleKey: 'sign-in' });

		expect(derivePageTitle([login], false)).toEqual({
			kind: 'label',
			labelKey: 'sign-in',
		});
		expect(derivePageTitle([login], true)).toEqual({
			kind: 'label',
			labelKey: 'page-not-found',
		});
		expect(
			derivePageTitle([match({ crumbs: 'shell' }, 'error')], false),
		).toEqual({ kind: 'label', labelKey: 'something-went-wrong' });
		expect(derivePageTitle([match({ crumbs: 'shell' })], false)).toEqual({
			kind: 'label',
			labelKey: 'seo-default-title',
		});
	});
});

const mountAt = async (
	path: string,
	crumbs: () => CrumbSpec[],
	options: { canResolveNames: boolean; cached?: string },
) => {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	if (options.cached) {
		queryClient.setQueryData(['title-test', undefined], {
			name: options.cached,
		});
	}
	const root = createRootRoute({
		staticData: { crumbs: 'shell' },
		component: () => (
			<QueryClientProvider client={queryClient}>
				<DocumentTitle canResolveNames={options.canResolveNames} />
				<Outlet />
			</QueryClientProvider>
		),
	});
	const page = createRoute({
		getParentRoute: () => root,
		path,
		staticData: { crumbs },
		component: () => null,
	});
	const router = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree: root.addChildren([page]),
			history: createMemoryHistory({ initialEntries: [path] }),
		}),
	);
	render(<RouterProvider router={router} />);
	await waitFor(() => expect(document.title).not.toBe(''));

	return queryClient;
};

describe('DocumentTitle', () => {
	afterEach(() => {
		cleanup();
	});

	test('shows « Page · PublyApp » with exactly one <title>', async () => {
		await mountAt('/roles', () => [{ kind: 'label', labelKey: 'roles' }], {
			canResolveNames: true,
		});

		expect(document.title).toBe('L:roles · PublyApp');
		expect(document.querySelectorAll('title')).toHaveLength(1);
	});

	test('a detail page shows the loaded name', async () => {
		await mountAt(
			'/roles',
			() => [{ kind: 'label', labelKey: 'roles' }, entity(undefined)],
			{ canResolveNames: true, cached: 'Editors' },
		);

		await waitFor(() => expect(document.title).toBe('Editors · PublyApp'));
	});

	test('without a proven session the name is never requested', async () => {
		await mountAt(
			'/roles',
			() => [{ kind: 'label', labelKey: 'roles' }, entity(undefined)],
			{ canResolveNames: false, cached: 'Editors' },
		);

		expect(document.title).toBe('L:roles · PublyApp');
	});

	test('a page inside an item carries the item name, and not before it loads', async () => {
		const trail = () => [
			{ kind: 'label' as const, labelKey: 'orgs' },
			entity(undefined),
			{ kind: 'label' as const, labelKey: 'users' },
		];
		await mountAt('/users', trail, { canResolveNames: true, cached: 'Acme' });
		await waitFor(() =>
			expect(document.title).toBe('L:users · Acme · PublyApp'),
		);

		cleanup();
		await mountAt('/users2', trail, { canResolveNames: false, cached: 'Acme' });
		expect(document.title).toBe('L:users · PublyApp');
	});

	test.each([
		[403, 'L:roles · PublyApp'],
		[404, 'L:page-not-found · PublyApp'],
		[500, 'Editors · PublyApp'],
	])(
		'a refetch answered %i: the tab follows the page, a server error keeps the name',
		async (status, expected) => {
			const queryClient = await mountAt(
				'/roles',
				() => [{ kind: 'label', labelKey: 'roles' }, entity(undefined, status)],
				{ canResolveNames: true, cached: 'Editors' },
			);
			await waitFor(() => expect(document.title).toBe('Editors · PublyApp'));

			await queryClient.refetchQueries();

			await waitFor(() => expect(document.title).toBe(expected));
		},
	);
});
