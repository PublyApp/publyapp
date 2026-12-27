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
import { derivePageTitle, type MatchForTitle } from './page-title';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => (key === 'seo-default-title' ? 'PublyApp' : `L:${key}`),
	}),
}));

type RouteLike = {
	id: string;
	fullPath: string;
	options?: {
		head?: unknown;
		staticData?: { crumbs?: unknown; titleKey?: string };
	};
	children?: RouteLike[] | Record<string, RouteLike>;
};

const walk = (route: RouteLike, out: RouteLike[] = []): RouteLike[] => {
	out.push(route);
	const children = Array.isArray(route.children)
		? route.children
		: Object.values(route.children ?? {});
	for (const child of children) {
		walk(child, out);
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
	'/field-validation',
	'/health',
]);

const commonJson = (locale: 'en' | 'fr'): Record<string, string> =>
	JSON.parse(
		readFileSync(
			path.resolve(
				__dirname,
				`../../../../../packages/shared-ts/src/lib/i18n/json/common.${locale}.json`,
			),
			'utf8',
		),
	);

describe('every route has a tab title', () => {
	createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree,
			history: createMemoryHistory(),
		}),
	);
	const routes = walk(routeTree as RouteLike);

	test('a route has a breadcrumb trail, a titleKey or its own head', () => {
		const untitled = routes
			.filter((route) => {
				const data = route.options?.staticData;
				return (
					data?.crumbs === 'shell' &&
					!data.titleKey &&
					!route.options?.head &&
					!NO_LAYOUT.has(route.id) &&
					!NO_PAGE.has(route.fullPath)
				);
			})
			.map((route) => route.fullPath);

		expect(untitled).toEqual([]);
	});

	test('every titleKey exists in English and French', () => {
		const keys = routes
			.map((route) => route.options?.staticData?.titleKey)
			.filter((key): key is string => Boolean(key));
		const en = commonJson('en');
		const fr = commonJson('fr');

		expect(keys.length).toBeGreaterThan(4);
		for (const key of keys) {
			expect(en[key], key).toBeTruthy();
			expect(fr[key], key).toBeTruthy();
		}
	});
});

const entity = (name: string | undefined): CrumbSpec => ({
	kind: 'entity',
	query: () => ({
		queryKey: ['title-test', name],
		queryFn: () => Promise.resolve({ tenantId: 't1', name }),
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
	const queryClient = new QueryClient();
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
});
