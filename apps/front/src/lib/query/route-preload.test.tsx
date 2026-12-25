/**
 * @vitest-environment jsdom
 */
import type { QueryFunctionContext, QueryKey } from '@tanstack/react-query';
import {
	QueryCache,
	QueryClient,
	QueryClientProvider,
	useQuery,
} from '@tanstack/react-query';
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Link,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { router } from 'react-query-kit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';
import QueryDisplay from '~/components/query-display';
import type { displayMutationFeedback } from '~/lib/mutation-feedback/mutation-toast';
import { handleAuthedQueryError } from '~/router';

import type { Logger } from '@org/shared-ts/lib/logger';

import { preloadRouteQueries, type RouteQuerySpecEntry } from './route-preload';

const mocks = vi.hoisted(() => ({
	loggerWarn: vi.fn<Logger['warn']>(),
	triggerSessionInvalidated: vi.fn<() => void>(),
}));

vi.mock('@org/shared-ts/lib/logger', () => ({
	logger: {
		warn: mocks.loggerWarn,
		error: vi.fn<Logger['error']>(),
		info: vi.fn<Logger['info']>(),
		debug: vi.fn<Logger['debug']>(),
	},
	toLogError: (error: unknown) =>
		error instanceof Error ? error : new Error(String(error)),
}));

vi.mock('~/lib/session/session-invalidation-channel', () => ({
	triggerSessionInvalidated: mocks.triggerSessionInvalidated,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayMutationFeedback: vi.fn<typeof displayMutationFeedback>(() =>
		Promise.resolve(),
	),
}));

vi.mock('react-i18next', async (importOriginal) => {
	const actual = await importOriginal<typeof import('react-i18next')>();

	return {
		...actual,
		useTranslation: () => ({
			t: (key: string) => key,
			i18n: { language: 'en' },
		}),
	};
});

const UNAUTHORIZED = { responseStatusCode: 401, title: 'Unauthorized' };

type DeferredRejection = { reject?: (reason?: unknown) => void };

const buildQueryClient = (options: { staleTime?: number } = {}): QueryClient =>
	new QueryClient({
		defaultOptions: {
			queries: { retry: false, staleTime: options.staleTime },
		},
		queryCache: new QueryCache({ onError: handleAuthedQueryError }),
	});

/** A one-leaf family under a test-only root, so each test owns its own key. */
const leaf = <TData, TVariables = void>(
	name: string,
	config: {
		fetcher: (variables: TVariables) => Promise<TData>;
		staleTime?: number;
	},
) => {
	const family = router(['preload-test', name], {
		leaf: router.query<TData, TVariables>(config),
	});

	return family.leaf;
};

const infiniteLeaf = (
	name: string,
	fetcher: (
		variables: void,
		context: QueryFunctionContext<QueryKey, undefined>,
	) => Promise<{ pageParam: unknown; aborted: boolean | null }>,
) => {
	const family = router(['preload-test', name], {
		leaf: router.infiniteQuery<
			{ pageParam: unknown; aborted: boolean | null },
			void,
			Error,
			undefined
		>({
			fetcher,
			initialPageParam: undefined,
			getNextPageParam: () => undefined,
		}),
	});

	return family.leaf;
};

type HarnessOptions = {
	queryClient: QueryClient;
	spec: Record<string, RouteQuerySpecEntry>;
	homeComponent?: () => ReactNode;
	destComponent?: () => ReactNode;
};

/** Throwaway two-route tree: `/` links to `/staff` (a real path in the
 * generated tree, so `Link`'s literal types accept it), whose loader is the
 * real `preloadRouteQueries` call a covered route would declare.
 * `defaultPreload: 'intent'` + `defaultPreloadStaleTime: 0` mirror the
 * production router, so a second hover really re-runs the loader (the router
 * never masks the query cache's own freshness). */
const renderHarness = ({
	queryClient,
	spec,
	homeComponent,
	destComponent,
}: HarnessOptions) => {
	let loaderRuns = 0;
	const rootRoute = createRootRoute({
		component: () => <Outlet />,
		staticData: { crumbs: 'shell' },
	});
	const homeRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: '/',
		staticData: { crumbs: 'shell' },
		component:
			homeComponent ??
			(() => (
				<div>
					<Link to="/staff">go to dest</Link>
				</div>
			)),
	});
	// The throwaway tree is not the generated one: widen its options exactly as
	// the $roleId loader test does, so the Register-constrained literals do not
	// reject it.
	const destRoute = createRoute(
		widenOptions<Parameters<typeof createRoute>[0]>({
			getParentRoute: () => rootRoute,
			path: '/staff',
			staticData: { crumbs: 'shell' },
			loader: ({ context }: { context: { queryClient: QueryClient } }) => {
				loaderRuns += 1;
				preloadRouteQueries(context.queryClient, spec);
			},
			component:
				destComponent ?? (() => <div data-testid="dest-page">dest</div>),
		}),
	);
	const router = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree: rootRoute.addChildren([homeRoute, destRoute]),
			history: createMemoryHistory({ initialEntries: ['/'] }),
			context: { queryClient },
			defaultPreload: 'intent',
			defaultPreloadStaleTime: 0,
		}),
	);

	render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);

	return { router, loaderRuns: () => loaderRuns };
};

const hoverOnce = async (
	link: HTMLElement,
	harness: ReturnType<typeof renderHarness>,
	queryClient: QueryClient,
): Promise<void> => {
	const before = harness.loaderRuns();
	fireEvent.mouseEnter(link);
	await waitFor(() => expect(harness.loaderRuns()).toBe(before + 1));
	await waitFor(() => expect(queryClient.isFetching()).toBe(0));
};

const findDestLink = async (): Promise<HTMLElement> =>
	await screen.findByRole('link', { name: 'go to dest' });

beforeEach(() => {
	window.history.pushState({}, '', '/staff/staff-users');
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('preloadRouteQueries', () => {
	test('a cold hover fetches the destination query exactly once, without navigating', async () => {
		const fetcher = vi.fn<() => Promise<{ ok: boolean }>>(async () => ({
			ok: true,
		}));
		const declaration = leaf('cold', { fetcher });
		const queryClient = buildQueryClient();
		const harness = renderHarness({
			queryClient,
			spec: { cold: { options: declaration, variables: undefined } },
		});

		const link = await findDestLink();
		expect(fetcher).not.toHaveBeenCalled();

		await hoverOnce(link, harness, queryClient);

		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(queryClient.getQueryData(declaration.getKey())).toEqual({
			ok: true,
		});
		expect(screen.queryByTestId('dest-page')).toBeNull();
	});

	test('a warm hover does not refetch when the declaration sets no staleTime (C1)', async () => {
		const fetcher = vi.fn<() => Promise<{ ok: boolean }>>(async () => ({
			ok: true,
		}));
		const declaration = leaf('warm', { fetcher });
		const queryClient = buildQueryClient({ staleTime: 60_000 });
		const harness = renderHarness({
			queryClient,
			spec: { warm: { options: declaration, variables: undefined } },
		});

		const link = await findDestLink();
		await hoverOnce(link, harness, queryClient);
		await hoverOnce(link, harness, queryClient);

		expect(fetcher).toHaveBeenCalledTimes(1);
		const entry = queryClient
			.getQueryCache()
			.find({ queryKey: declaration.getKey(), exact: true });
		expect(
			(entry?.options as { staleTime?: number } | undefined)?.staleTime,
		).toBe(60_000);
	});

	test('a failing preload is silent, then the page shows its own error', async () => {
		const fetcher = vi.fn<() => Promise<never>>(async () => {
			throw new Error('boom');
		});
		const declaration = leaf('fail', { fetcher });
		const queryClient = buildQueryClient();
		const DestPage = () => {
			const query = useQuery({
				queryKey: declaration.getKey(),
				queryFn: () => fetcher(),
			});

			return (
				<QueryDisplay
					query={query}
					ErrorSlot={<div data-testid="dest-error">error</div>}
				/>
			);
		};
		const harness = renderHarness({
			queryClient,
			spec: { failing: { options: declaration, variables: undefined } },
			destComponent: DestPage,
		});

		const link = await findDestLink();
		await hoverOnce(link, harness, queryClient);

		expect(mocks.loggerWarn).toHaveBeenCalledTimes(1);
		expect(mocks.triggerSessionInvalidated).not.toHaveBeenCalled();
		expect(screen.queryByTestId('dest-error')).toBeNull();
		expect(screen.queryByTestId('dest-page')).toBeNull();

		fireEvent.click(link);

		expect(await screen.findByTestId('dest-error')).toBeTruthy();
	});

	test('an expired session does not log out on hover, but does when the click lands during the pending preload', async () => {
		const pending: DeferredRejection = {};
		const fetcher = vi.fn<() => Promise<object>>(
			() =>
				new Promise<never>((_resolve, reject) => {
					pending.reject = reject;
				}),
		);
		const declaration = leaf('expired', { fetcher });
		const queryClient = buildQueryClient();
		const DestPage = () => {
			useQuery({ queryKey: declaration.getKey(), queryFn: () => fetcher() });

			return <div data-testid="dest-page">dest</div>;
		};
		renderHarness({
			queryClient,
			spec: { expired: { options: declaration, variables: undefined } },
			destComponent: DestPage,
		});

		const link = await findDestLink();
		fireEvent.mouseEnter(link);
		await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

		fireEvent.click(link);
		expect(await screen.findByTestId('dest-page')).toBeTruthy();

		pending.reject?.(UNAUTHORIZED);

		await waitFor(() =>
			expect(mocks.triggerSessionInvalidated).toHaveBeenCalledTimes(1),
		);
	});

	test('an expired session on a hover with nothing rendered stays silent', async () => {
		const pending: DeferredRejection = {};
		const fetcher = vi.fn<() => Promise<object>>(
			() =>
				new Promise<never>((_resolve, reject) => {
					pending.reject = reject;
				}),
		);
		const declaration = leaf('expired-silent', { fetcher });
		const queryClient = buildQueryClient();
		renderHarness({
			queryClient,
			spec: { expired: { options: declaration, variables: undefined } },
		});

		const link = await findDestLink();
		fireEvent.mouseEnter(link);
		await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

		pending.reject?.(UNAUTHORIZED);

		await waitFor(() => expect(mocks.loggerWarn).toHaveBeenCalledTimes(1));
		expect(mocks.triggerSessionInvalidated).not.toHaveBeenCalled();
	});

	test('a query an already-mounted page observes is never re-warmed (M3)', async () => {
		const fetcher = vi.fn<() => Promise<{ ok: boolean }>>(async () => {
			if (fetcher.mock.calls.length > 1) {
				throw UNAUTHORIZED;
			}
			return { ok: true };
		});
		const declaration = leaf('mounted', { fetcher });
		const HomePage = () => {
			const query = useQuery({
				queryKey: declaration.getKey(),
				queryFn: () => fetcher(),
			});

			return (
				<div>
					<Link to="/staff">go to dest</Link>
					<span data-testid="home-status">{query.status}</span>
				</div>
			);
		};
		const queryClient = buildQueryClient({ staleTime: 0 });
		const harness = renderHarness({
			queryClient,
			spec: { mounted: { options: declaration, variables: undefined } },
			homeComponent: HomePage,
		});

		await waitFor(() =>
			expect(screen.getByTestId('home-status').textContent).toBe('success'),
		);
		expect(fetcher).toHaveBeenCalledTimes(1);

		await hoverOnce(await findDestLink(), harness, queryClient);

		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(mocks.triggerSessionInvalidated).not.toHaveBeenCalled();
	});

	test('a staleTime: Infinity declaration is never refetched (M2)', async () => {
		const fetcher = vi.fn<() => Promise<{ ok: boolean }>>(async () => ({
			ok: true,
		}));
		const declaration = leaf('session-stable', {
			fetcher,
			staleTime: Infinity,
		});
		const queryClient = buildQueryClient({ staleTime: 0 });
		const harness = renderHarness({
			queryClient,
			spec: { stable: { options: declaration, variables: undefined } },
		});

		const link = await findDestLink();
		await hoverOnce(link, harness, queryClient);
		await hoverOnce(link, harness, queryClient);

		expect(fetcher).toHaveBeenCalledTimes(1);
		const entry = queryClient
			.getQueryCache()
			.find({ queryKey: declaration.getKey(), exact: true });
		expect(
			(entry?.options as { staleTime?: number } | undefined)?.staleTime,
		).toBe(Infinity);
	});

	test('a synchronously throwing fetcher never escapes the loader', async () => {
		const queryClient = buildQueryClient();
		const throwing = leaf('throwing-fetcher', {
			fetcher: () => {
				throw new Error('boom');
			},
		});
		const spec = {
			throwingFetcher: {
				options: throwing,
				variables: undefined,
			},
		} satisfies Record<string, RouteQuerySpecEntry>;

		expect(() => preloadRouteQueries(queryClient, spec)).not.toThrow();
		await waitFor(() => expect(mocks.loggerWarn).toHaveBeenCalledTimes(1));
	});

	test('a declaration whose getFetchOptions throws never escapes the loader', async () => {
		// The declaration itself throws while `preloadRouteQueries` builds the
		// warm plan: that is the synchronous `catch`, not the rejected-fetch
		// path the previous test covers.
		const queryClient = buildQueryClient();
		const spec = {
			throwingDeclaration: {
				options: {
					getFetchOptions: () => {
						throw new Error('boom');
					},
				},
				variables: undefined,
			},
		} satisfies Record<string, RouteQuerySpecEntry>;

		expect(() => preloadRouteQueries(queryClient, spec)).not.toThrow();
		await waitFor(() => expect(mocks.loggerWarn).toHaveBeenCalledTimes(1));
	});

	test('an infinite entry warms the { pages, pageParams } shape with the page signal', async () => {
		const fetcher = vi.fn<
			(
				_variables: void,
				context: QueryFunctionContext<QueryKey, undefined>,
			) => Promise<{ pageParam: unknown; aborted: boolean | null }>
		>(async (_variables, { pageParam, signal }) => ({
			pageParam,
			aborted: signal?.aborted ?? null,
		}));
		const declaration = infiniteLeaf('infinite', fetcher);
		const queryClient = buildQueryClient();

		preloadRouteQueries(queryClient, {
			infinite: { options: declaration, variables: undefined },
		});

		await waitFor(() => expect(queryClient.isFetching()).toBe(0));

		const data = queryClient.getQueryData(declaration.getKey());
		expect(Array.isArray(data)).toBe(false);
		expect(data).toEqual({
			pages: [{ pageParam: undefined, aborted: false }],
			pageParams: [undefined],
		});
		expect(fetcher).toHaveBeenCalledTimes(1);
	});
});
