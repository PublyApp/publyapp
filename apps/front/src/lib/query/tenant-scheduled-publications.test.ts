import { QueryClient } from '@tanstack/react-query';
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
	test('invalidates every window for one tenant', async () => {
		const {
			invalidateTenantScheduledPublications,
			TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY,
		} = await requireScheduledPublicationsModule();
		const queryClient = new QueryClient();
		const invalidateQueries = vi
			.spyOn(queryClient, 'invalidateQueries')
			.mockResolvedValue(undefined);

		await invalidateTenantScheduledPublications(queryClient, 'tenant-1');

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: expect.arrayContaining([
				'tenant',
				TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY[0],
				'tenant-1',
			]),
		});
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

describe('scheduledPublicationsQueryOptions', () => {
	test('uses a tenant-scoped key and calls posts.publications.get', async () => {
		const {
			scheduledPublicationsQueryOptions,
			TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY,
		} = await requireScheduledPublicationsModule();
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

		const key = scheduledPublicationsQueryOptions.queryKey(variables);
		const result = await scheduledPublicationsQueryOptions.fetcher(variables);

		expect(key[0]).toBe('tenant');
		expect(key).toContain(TENANT_SCHEDULED_PUBLICATIONS_QUERY_KEY[0]);
		expect(key).toContain('tenant-1');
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

describe('postPublicationsQueryOptions', () => {
	test('asks for one post, with no window, under the tenant scheduled-publications key', async () => {
		const {
			postPublicationsQueryOptions,
			invalidateTenantScheduledPublications,
		} = await requireScheduledPublicationsModule();
		const get = vi.fn<GetPublications>().mockResolvedValue({ data: [] });
		const byPostId = vi
			.fn<(postId: string) => StubApiClient>()
			.mockReturnValue({ publications: { get } });
		mocks.getOrCreateClient.mockReturnValue({ posts: { byPostId } });
		const variables = { tenantId: 'tenant-1', postId: 'post-1' };

		const key = postPublicationsQueryOptions.queryKey(variables);
		const result = await postPublicationsQueryOptions.fetcher(variables);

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

describe('scheduledPublicationsInfiniteQueryOptions', () => {
	const variables = {
		tenantId: 'tenant-1',
		from: new Date('2026-08-01T00:00:00.000Z'),
		to: new Date('2026-08-31T23:59:59.999Z'),
		statuses: ['scheduled', 'paused'],
		limit: 100,
	};

	const pageWithCursor = (nextCursor: string | null) =>
		({ nextCursor }) as FindScheduledPublicationsResponse;

	test('key is the array the hook built before extraction', async () => {
		const { scheduledPublicationsInfiniteQueryOptions } =
			await requireScheduledPublicationsModule();

		expect(
			scheduledPublicationsInfiniteQueryOptions.queryKey(variables),
		).toEqual([
			'tenant',
			'tenant-scheduled-publications',
			'tenant-1',
			{
				from: '2026-08-01T00:00:00.000Z',
				to: '2026-08-31T23:59:59.999Z',
				status: 'scheduled,paused',
				limit: '100',
			},
			0,
		]);
		expect(
			scheduledPublicationsInfiniteQueryOptions.queryKey({
				...variables,
				restartKey: 3,
			}),
		).toEqual([
			'tenant',
			'tenant-scheduled-publications',
			'tenant-1',
			{
				from: '2026-08-01T00:00:00.000Z',
				to: '2026-08-31T23:59:59.999Z',
				status: 'scheduled,paused',
				limit: '100',
			},
			3,
		]);
	});

	test('fetcher narrows pageParam to the string cursor', async () => {
		const { scheduledPublicationsInfiniteQueryOptions } =
			await requireScheduledPublicationsModule();
		const get = vi
			.fn<GetPublications>()
			.mockResolvedValue({ data: [], nextCursor: null });
		mocks.getOrCreateClient.mockReturnValue({
			posts: { publications: { get } },
		});

		await scheduledPublicationsInfiniteQueryOptions.fetcher(
			variables,
			undefined,
		);
		await scheduledPublicationsInfiniteQueryOptions.fetcher(
			variables,
			'cursor-2',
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
		const { scheduledPublicationsInfiniteQueryOptions } =
			await requireScheduledPublicationsModule();
		const { getNextPageParam } = scheduledPublicationsInfiniteQueryOptions;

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
