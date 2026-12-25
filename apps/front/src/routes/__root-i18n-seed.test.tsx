/**
 * @vitest-environment jsdom
 */
import { QueryClient } from '@tanstack/react-query';
import {
	createMemoryHistory,
	createRouter,
	RouterProvider,
} from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { act } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');

const mocks = vi.hoisted(() => ({
	readBrowserCookies: vi.fn<() => string | undefined>(),
	loadI18nForRequest:
		vi.fn<typeof import('~/server/i18n-locale').loadI18nForRequest>(),
}));

vi.mock('~/lib/browser-cookie/browser-cookie', () => ({
	readBrowserCookies: mocks.readBrowserCookies,
}));

vi.mock('~/server/panel-state', () => ({
	readPanelOpenForRequest: vi.fn<() => Promise<boolean>>(async () => true),
	setPanelOpen: vi.fn<() => Promise<void>>(),
}));

vi.mock('~/server/i18n-locale', () => ({
	loadI18nForRequest: mocks.loadI18nForRequest,
	setLocale: vi.fn<() => Promise<void>>(),
}));

vi.mock('~/lib/i18n/client', () => ({
	initI18nOnClient: vi.fn<(instance: unknown) => Promise<void>>(
		async () => undefined,
	),
}));

import enResource from '~/i18n/locales/en';
import frResource from '~/i18n/locales/fr';

import { i18nBackend } from '@org/shared-ts/lib/i18n/backend';
import { GLOBAL_I18N_NAMESPACES } from '@org/shared-ts/lib/i18n/namespaces';

import { Route as RootRoute } from './__root';

const serverRenderedContext = (locale: 'fr' | 'en') => {
	const resource = locale === 'fr' ? frResource : enResource;
	return {
		locale,
		namespaces: [...GLOBAL_I18N_NAMESPACES],
		resources: {
			[locale]: {
				common: resource.common,
				'response-message': resource['response-message'],
				validation: resource.validation,
			},
		},
		namespaceLoadError: null,
	};
};

afterEach(() => {
	Reflect.deleteProperty(window, '__ENV__');
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

describe('root shell seeds the browser i18n instance (#2763)', () => {
	test('after a server render, an offline client navigation still gets French text', async () => {
		Object.assign(window, {
			__ENV__: { PUBLIC_API_BASE_URL: 'https://api.example.test' },
		});
		// Server-rendered, hydrated page: the route context carries the catalogues.
		mocks.readBrowserCookies.mockReturnValue(undefined);
		mocks.loadI18nForRequest.mockResolvedValue(serverRenderedContext('fr'));
		const queryClient = new QueryClient();
		const router = createRouter({
			routeTree: RootRoute,
			history: createMemoryHistory({ initialEntries: ['/'] }),
			context: { queryClient },
		});
		setupRouterSsrQueryIntegration({ router, queryClient });
		await router.load();
		const root = createRoot(document);
		await act(async () => {
			root.render(<RouterProvider router={router} />);
		});
		// The seed effect resolves the browser loading instance asynchronously.
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 0));
		});

		// The network is gone: any namespace fetch now fails.
		mocks.readBrowserCookies.mockReturnValue('locale=fr');
		vi.spyOn(i18nBackend, 'read').mockImplementation(
			(_language, _namespace, done) => {
				done(new Error('offline'), null);
			},
		);
		const beforeLoad = RootRoute.options.beforeLoad as (options: {
			location: { pathname: string };
			matches: readonly unknown[];
		}) => Promise<{
			namespaceLoadError: string | null;
			resources: { fr?: { common?: Record<string, unknown> } };
		}>;
		const context = await beforeLoad({
			location: { pathname: '/' },
			matches: [],
		});

		expect(context.namespaceLoadError).toBeNull();
		expect(context.resources.fr?.common?.['offline-title']).toBe(
			frResource.common['offline-title'],
		);
		root.unmount();
	});
});
