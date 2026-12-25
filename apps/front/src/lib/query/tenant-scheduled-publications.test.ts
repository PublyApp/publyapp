import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

import type { FindScheduledPublicationsResponse } from '@org/client-ts/models/index';

type GetPublications = (config?: {
	queryParameters?: Record<string, string>;
}) => Promise<FindScheduledPublicationsResponse>;

// Partial fake of the generated API client: each test wires only the branch it calls.

const mocks = vi.hoisted(() => ({
	getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: mocks.getOrCreateClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

const requireScheduledPublicationsModule = async () => {
	return import('./tenant-scheduled-publications');
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe('scheduled-publications query parameters', () => {
	test('serializes the ISO window and one validated scalar status CSV', async () => {
		const { buildFindScheduledPublicationsQueryParameters } =
			await requireScheduledPublicationsModule();

		expect(
			buildFindScheduledPublicationsQueryParameters({
				from: new Date('2026-08-01T00:00:00.000Z'),
				to: new Date('2026-08-31T23:59:59.999Z'),
				statuses: [' scheduled ', 'bogus', 'in_progress', 'scheduled'],
				cursor: ' cursor-2 ',
				limit: 50,
			}),
		).toEqual({
			from: '2026-08-01T00:00:00.000Z',
			to: '2026-08-31T23:59:59.999Z',
			status: 'scheduled,in_progress',
			cursor: 'cursor-2',
			limit: '50',
		});
	});
});

describe('invalidateTenantScheduledPublications', () => {
	test('invalidates every scheduled-publication leaf for one tenant', async () => {
		const {
			invalidateTenantScheduledPublications,
			tenantScheduledPublicationsApi,
		} = await requireScheduledPublicationsModule();
		const queryClient = new QueryClient();
		const invalidateQueries = vi
			.spyOn(queryClient, 'invalidateQueries')
			.mockResolvedValue(undefined);

		await invalidateTenantScheduledPublications(queryClient, 'tenant-1');

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: tenantScheduledPublicationsApi.scheduled.getKey({
				tenantId: 'tenant-1',
			}),
		});
		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: tenantScheduledPublicationsApi.postPublications.getKey({
				tenantId: 'tenant-1',
			}),
		});
		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: tenantScheduledPublicationsApi.calendar.getKey({
				tenantId: 'tenant-1',
			}),
		});
	});

	test('marks the calendar stale while another leaf’s refetch is still pending', async () => {
		const {
			invalidateTenantScheduledPublications,
			tenantScheduledPublicationsApi,
		} = await requireScheduledPublicationsModule();
		const queryClient = new QueryClient();
		const postPublicationsKey =
			tenantScheduledPublicationsApi.postPublications.getKey({
				tenantId: 'tenant-1',
				postId: 'post-1',
			});
		const calendarKey = tenantScheduledPublicationsApi.calendar.getKey({
			tenantId: 'tenant-1',
		});

		// One leaf is active and its refetch never returns until we settle it:
		// a sequential invalidation would still wait on it here, and the calendar
		// would keep serving rows it already knows are stale.
		let settleRefetch: (
			page: FindScheduledPublicationsResponse,
		) => void = () => {};
		const pendingRefetch = new Promise<FindScheduledPublicationsResponse>(
			(resolve) => {
				settleRefetch = resolve;
			},
		);
		queryClient.setQueryData(postPublicationsKey, { data: [] });
		queryClient.setQueryData(calendarKey, { pages: [], pageParams: [] });
		const observer = new QueryObserver(queryClient, {
			queryKey: postPublicationsKey,
			queryFn: () => pendingRefetch,
			// Fresh on subscribe: the pending fetch is the invalidation's own.
			staleTime: Infinity,
		});
		const unsubscribe = observer.subscribe(() => {});

		const invalidation = invalidateTenantScheduledPublications(
			queryClient,
			'tenant-1',
		);
		// All three marks happen in one synchronous batch, before any refetch
		// settles: the calendar is already stale here.
		expect(queryClient.getQueryState(calendarKey)?.isInvalidated).toBe(true);
		expect(queryClient.getQueryState(postPublicationsKey)?.isInvalidated).toBe(
			true,
		);

		settleRefetch({ data: [] });
		await invalidation;
		unsubscribe();
	});
});

describe('scheduled-publication row mapping', () => {
	test('keeps backend order and rejects rows without stable identity or dates', async () => {
		const { toScheduledPublicationRows } =
			await requireScheduledPublicationsModule();
		const firstInstant = new Date('2026-08-20T13:30:00.000Z');
		const secondInstant = new Date('2026-08-20T14:30:00.000Z');

		const rows = toScheduledPublicationRows({
			data: [
				{
					publicationId: 'pub-2',
					postId: 'post-2',
					postBodyPreview: 'Second from the backend',
					accountDisplayHandle: '@second.example',
					status: 'paused',
					postStatus: 'partial',
					scheduledAtUtc: secondInstant,
					scheduledAtLocal: '2026-08-20T16:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
				{
					publicationId: 'pub-1',
					postId: 'post-1',
					postBodyPreview: 'First by id, second in payload',
					accountDisplayHandle: '@first.example',
					status: 'scheduled',
					postStatus: 'scheduled',
					scheduledAtUtc: firstInstant,
					scheduledAtLocal: '2026-08-20T15:30:00+02:00',
					timeZone: 'Europe/Paris',
				},
				{
					postId: 'post-without-publication',
					scheduledAtUtc: firstInstant,
					scheduledAtLocal: '2026-08-20T15:30:00+02:00',
				},
				{
					publicationId: 'pub-without-date',
					scheduledAtLocal: 'not-a-local-date',
				},
				{
					publicationId: 'pub-with-invalid-local-date',
					scheduledAtUtc: firstInstant,
					scheduledAtLocal: 'not-a-local-date',
				},
			],
		});

		expect(rows.map((row) => row.id)).toEqual(['pub-2', 'pub-1']);
		expect(rows[0]).toMatchObject({
			publicationId: 'pub-2',
			postBodyPreview: 'Second from the backend',
			scheduledAtUtc: secondInstant,
			scheduledAtLocal: '2026-08-20T16:30:00+02:00',
			timeZone: 'Europe/Paris',
			// Absent on the wire = a plain, live, single-destination row.
			publishedCount: 0,
			destinationCount: 0,
			superseded: false,
			customized: false,
		});
	});

	test('carries the destination counts, the replaced flag and the customized flag', async () => {
		const { toScheduledPublicationRows } =
			await requireScheduledPublicationsModule();

		const [row] = toScheduledPublicationRows({
			data: [
				{
					publicationId: 'pub-mixed',
					postId: 'post-mixed',
					socialAccountId: '0198c7a2-0000-7000-8000-000000000003',
					status: 'failed',
					postStatus: 'failed',
					publishedCount: 1,
					destinationCount: 2,
					superseded: true,
					customized: true,
					scheduledAtUtc: new Date('2026-08-20T13:30:00.000Z'),
					scheduledAtLocal: '2026-08-20T15:30:00+02:00',
				},
			],
		});

		expect(row).toMatchObject({
			socialAccountId: '0198c7a2-0000-7000-8000-000000000003',
			postStatus: 'failed',
			publishedCount: 1,
			destinationCount: 2,
			superseded: true,
			customized: true,
		});
	});
});

describe('tenantScheduledPublicationsApi.scheduled', () => {
	test('keys each window under the tenant and calls posts.publications.get', async () => {
		const { tenantScheduledPublicationsApi } =
			await requireScheduledPublicationsModule();
		const get = vi
			.fn<GetPublications>()
			.mockResolvedValue({ data: [], nextCursor: null });
		mocks.getOrCreateClient.mockReturnValue({
			posts: { publications: { get } },
		});
		const variables = {
			tenantId: 'tenant-1',
			from: new Date('2026-08-01T00:00:00.000Z'),
			to: new Date('2026-08-31T23:59:59.999Z'),
			statuses: ['scheduled', 'paused'],
			limit: 100,
		};

		const key = tenantScheduledPublicationsApi.scheduled.getKey(variables);
		const result =
			await tenantScheduledPublicationsApi.scheduled.fetcher(variables);

		expect(key).toEqual([
			'tenant',
			'tenant-scheduled-publications',
			'scheduled',
			variables,
		]);
		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('tenant-1');
		expect(get).toHaveBeenCalledWith({
			queryParameters: {
				from: '2026-08-01T00:00:00.000Z',
				to: '2026-08-31T23:59:59.999Z',
				status: 'scheduled,paused',
				limit: '100',
			},
		});
		expect(result).toEqual({ data: [], nextCursor: null });
	});
});

describe('tenantScheduledPublicationsApi.postPublications', () => {
	test('asks for one post, with no window, under the tenant scheduled-publications family', async () => {
		const {
			tenantScheduledPublicationsApi,
			invalidateTenantScheduledPublications,
		} = await requireScheduledPublicationsModule();
		const get = vi.fn<GetPublications>().mockResolvedValue({ data: [] });
		const byPostId = vi
			.fn<(postId: string) => StubApiClient>()
			.mockReturnValue({ publications: { get } });
		mocks.getOrCreateClient.mockReturnValue({ posts: { byPostId } });
		const variables = { tenantId: 'tenant-1', postId: 'post-1' };

		const key =
			tenantScheduledPublicationsApi.postPublications.getKey(variables);
		const result =
			await tenantScheduledPublicationsApi.postPublications.fetcher(variables);

		expect(byPostId).toHaveBeenCalledWith('post-1');
		expect(get).toHaveBeenCalledWith();
		expect(result).toEqual({ data: [] });

		// The queue's tenant-wide invalidation reaches it.
		const qc = new QueryClient();
		qc.setQueryData(key, result);
		await invalidateTenantScheduledPublications(qc, 'tenant-1');
		expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
	});
});

describe('tenantScheduledPublicationsApi.calendar', () => {
	const variables = {
		tenantId: 'tenant-1',
		from: new Date('2026-08-01T00:00:00.000Z'),
		to: new Date('2026-08-31T23:59:59.999Z'),
		statuses: ['scheduled', 'paused'],
		limit: 100,
	};

	const pageWithCursor = (nextCursor: string | null) =>
		({ nextCursor }) as FindScheduledPublicationsResponse;

	const context = (pageParam: string | undefined) => ({
		client: new QueryClient(),
		queryKey: [
			'tenant',
			'tenant-scheduled-publications',
			'calendar',
			variables,
		],
		signal: new AbortController().signal,
		pageParam,
	});

	test('keys every window of the walk, restartKey included', async () => {
		const { tenantScheduledPublicationsApi } =
			await requireScheduledPublicationsModule();

		expect(tenantScheduledPublicationsApi.calendar.getKey(variables)).toEqual([
			'tenant',
			'tenant-scheduled-publications',
			'calendar',
			variables,
		]);
		expect(
			tenantScheduledPublicationsApi.calendar.getKey({
				...variables,
				restartKey: 3,
			}),
		).toEqual([
			'tenant',
			'tenant-scheduled-publications',
			'calendar',
			{ ...variables, restartKey: 3 },
		]);
	});

	test('fetcher narrows pageParam to the string cursor', async () => {
		const { tenantScheduledPublicationsApi } =
			await requireScheduledPublicationsModule();
		const get = vi
			.fn<GetPublications>()
			.mockResolvedValue({ data: [], nextCursor: null });
		mocks.getOrCreateClient.mockReturnValue({
			posts: { publications: { get } },
		});

		await tenantScheduledPublicationsApi.calendar.fetcher(
			variables,
			context(undefined),
		);
		await tenantScheduledPublicationsApi.calendar.fetcher(
			variables,
			context('cursor-2'),
		);

		expect(get).toHaveBeenNthCalledWith(1, {
			queryParameters: {
				from: '2026-08-01T00:00:00.000Z',
				to: '2026-08-31T23:59:59.999Z',
				status: 'scheduled,paused',
				limit: '100',
			},
		});
		expect(get).toHaveBeenNthCalledWith(2, {
			queryParameters: {
				from: '2026-08-01T00:00:00.000Z',
				to: '2026-08-31T23:59:59.999Z',
				status: 'scheduled,paused',
				cursor: 'cursor-2',
				limit: '100',
			},
		});
	});

	test('getNextPageParam walks cursors and stops on the end or a recycled cursor', async () => {
		const { tenantScheduledPublicationsApi } =
			await requireScheduledPublicationsModule();
		const { getNextPageParam } =
			tenantScheduledPublicationsApi.calendar.getFetchOptions(variables);

		expect(getNextPageParam(pageWithCursor('c2'), [], undefined, [])).toBe(
			'c2',
		);
		expect(
			getNextPageParam(pageWithCursor(null), [], undefined, []),
		).toBeUndefined();
		expect(
			getNextPageParam(pageWithCursor('c1'), [], undefined, ['c1']),
		).toBeUndefined();
	});
});
