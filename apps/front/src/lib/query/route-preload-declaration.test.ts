// @vitest-environment node
import { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { describe, expect, test, vi } from 'vitest';

import { preloadRouteQueries } from './route-preload';

vi.mock('@org/shared-ts/lib/logger', () => ({
	logger: { warn: vi.fn<() => void>() },
	toLogError: (error: unknown) => error,
}));

const plainFetcher = vi.fn<() => Promise<string>>(() =>
	Promise.resolve('plain'),
);

const family = router(['test', 'family'], {
	one: router.query<{ id: string }, { id: string }>({
		fetcher: (variables) => Promise.resolve({ id: variables.id }),
		staleTime: Infinity,
	}),
	plain: router.query<string>({ fetcher: plainFetcher }),
});

describe('preloadRouteQueries with a react-query-kit declaration', () => {
	test('warms the key the declaration itself builds, with its staleTime', async () => {
		const queryClient = new QueryClient();
		preloadRouteQueries(queryClient, {
			one: { options: family.one, variables: { id: 'a' } },
		});

		await vi.waitFor(() =>
			expect(queryClient.getQueryData(family.one.getKey({ id: 'a' }))).toEqual({
				id: 'a',
			}),
		);
		const query = queryClient
			.getQueryCache()
			.find({ queryKey: family.one.getKey({ id: 'a' }), exact: true });
		expect(query?.options).toMatchObject({ staleTime: Infinity });
		expect(query?.meta).toEqual({ routePreload: true });
	});

	test('never forces staleTime: undefined over the QueryClient default (C1)', async () => {
		const queryClient = new QueryClient({
			defaultOptions: { queries: { staleTime: 30_000 } },
		});
		preloadRouteQueries(queryClient, {
			plain: { options: family.plain, variables: undefined },
		});

		await vi.waitFor(() =>
			expect(queryClient.getQueryData(family.plain.getKey())).toBe('plain'),
		);
		const query = queryClient
			.getQueryCache()
			.find({ queryKey: family.plain.getKey(), exact: true });
		expect(query?.options).toMatchObject({ staleTime: 30_000 });
	});

	test('skips a query a page already observes (M3)', () => {
		const queryClient = new QueryClient();
		plainFetcher.mockClear();
		const observer = queryClient
			.getQueryCache()
			.build(queryClient, { queryKey: family.plain.getKey() });
		vi.spyOn(observer, 'getObserversCount').mockReturnValue(1);

		preloadRouteQueries(queryClient, {
			plain: { options: family.plain, variables: undefined },
		});

		expect(plainFetcher).not.toHaveBeenCalled();
	});
});
