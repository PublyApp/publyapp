import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

const mocks = vi.hoisted(() => ({
	getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: mocks.getOrCreateClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	buildFindTenantPublicationsQueryParameters,
	invalidateTenantPublications,
	isTenantPublicationStatus,
	publishNowMutation,
	schedulePostMutation,
	tenantPublicationsQueryOptions,
	TENANT_PUBLICATIONS_QUERY_KEY,
	toTenantPublicationRows,
} from '~/lib/query/tenant-publications';
import { untypedToJson } from '~/lib/testing/untyped-node-json';

import type {
	PublishNowBody,
	SchedulePostBody,
} from '@org/client-ts/models/index';

beforeEach(() => {
	vi.clearAllMocks();
});

describe('publishNowMutation', () => {
	const tenantId = '11111111-1111-1111-1111-111111111111';
	const postId = 'aaaaaaaa-aaaa-7aaa-8aaa-aaaaaaaaaaaa';
	const accountA = '01890a5d-ac96-774b-bcce-b302099a8057';
	const accountB = '01890a5d-ac96-774b-bcce-b302099a8058';

	const stubPost = () =>
		vi
			.fn<(body: PublishNowBody | SchedulePostBody) => Promise<object>>()
			.mockResolvedValue({});

	const stubClient = (post: ReturnType<typeof stubPost>) =>
		mocks.getOrCreateClient.mockReturnValue({
			posts: {
				byPostId: (id: string) => ({
					publishNow: { post },
					schedule: { post },
					postId: id,
				}),
			},
		});

	test('fires publish-now with one destination per account and overrides only where customized', async () => {
		const post = stubPost();
		stubClient(post);

		await publishNowMutation.mutationFn({
			postId,
			destinations: [
				{ socialAccountId: accountA },
				{
					socialAccountId: accountB,
					overrides: {
						segments: [{ position: 0, text: 'Shorter for B' }],
						media: {
							assetIds: ['asset-2', 'asset-1'],
							altTexts: [{ assetId: 'asset-2', altText: 'A cat' }],
						},
					},
				},
			],
			tenantId,
		});

		expect(mocks.getOrCreateClient).toHaveBeenCalledWith(tenantId);
		expect(post).toHaveBeenCalledTimes(1);
		const body = post.mock.calls[0]?.[0] as PublishNowBody;
		// The old accountIds shape is never mixed in (the server refuses both).
		expect(body.accountIds ?? null).toBeNull();
		expect(untypedToJson(body.destinations)).toEqual([
			{ socialAccountId: accountA },
			{
				socialAccountId: accountB,
				overrides: {
					segments: [{ position: 0, text: 'Shorter for B' }],
					media: {
						assetIds: ['asset-2', 'asset-1'],
						altTexts: [{ assetId: 'asset-2', altText: 'A cat' }],
					},
				},
			},
		]);
	});

	test('omits destinations when no target is checked', async () => {
		const post = stubPost();
		stubClient(post);

		await publishNowMutation.mutationFn({
			postId,
			destinations: [],
			tenantId,
		});

		const body = post.mock.calls[0]?.[0] as PublishNowBody;
		expect(body.destinations ?? null).toBeNull();
	});

	test('schedule sends destinations, the same-time default instant and the zone', async () => {
		const post = stubPost();
		stubClient(post);

		await schedulePostMutation.mutationFn({
			postId,
			destinations: [
				{
					socialAccountId: accountA,
					overrides: { segments: [{ position: 1, text: 'Follow-up for A' }] },
				},
				{ socialAccountId: accountB },
			],
			scheduledAt: '2026-11-02T09:30:00.000Z',
			timeZone: 'Europe/Paris',
			tenantId,
		});

		const body = post.mock.calls[0]?.[0] as SchedulePostBody;
		expect(untypedToJson(body.destinations)).toEqual([
			{
				socialAccountId: accountA,
				overrides: { segments: [{ position: 1, text: 'Follow-up for A' }] },
			},
			{ socialAccountId: accountB },
		]);
		expect(untypedToJson(body.scheduledAtLocal)).toBe(
			'2026-11-02T09:30:00.000Z',
		);
		expect(untypedToJson(body.timeZone)).toBe('Europe/Paris');
		expect(body.accountIds ?? null).toBeNull();
	});
});

describe('buildFindTenantPublicationsQueryParameters', () => {
	test('trims, filters to the wire vocabulary, dedupes, and joins statuses as ONE csv param', () => {
		expect(
			buildFindTenantPublicationsQueryParameters({
				statuses: [' published ', 'bogus', 'failed', 'failed'],
				cursor: ' cursor-123 ',
				limit: 50,
			}),
		).toEqual({
			status: 'published,failed',
			cursor: 'cursor-123',
			limit: '50',
		});
	});

	test('omits every param when variables carry nothing usable', () => {
		expect(
			buildFindTenantPublicationsQueryParameters({
				statuses: ['', '   '],
				cursor: '  ',
				limit: 0,
			}),
		).toEqual({});
	});
});

describe('isTenantPublicationStatus', () => {
	test('accepts exactly the PublicationWire.FormatStatus vocabulary', () => {
		for (const status of [
			'scheduled',
			'in_progress',
			'published',
			'failed',
			'paused',
		]) {
			expect(isTenantPublicationStatus(status)).toBe(true);
		}
	});

	test('rejects drift: casing, whitespace, unknown words', () => {
		for (const status of ['Published', 'published ', '', 'done']) {
			expect(isTenantPublicationStatus(status)).toBe(false);
		}
	});
});

describe('toTenantPublicationRows', () => {
	test('maps list items and keeps cause/url/status verbatim', () => {
		const updatedAt = new Date('2026-08-25T10:00:00Z');

		const rows = toTenantPublicationRows({
			data: [
				{
					id: '0198c7a2-0000-7000-8000-000000000001',
					postId: '0198c7a2-0000-7000-8000-000000000002',
					socialAccountId: '0198c7a2-0000-7000-8000-000000000003',
					accountLabel: '@team.publyapp.dev',
					postExcerpt: 'Hello world',
					status: 'published',
					externalUrl: 'https://bsky.app/role/team.publyapp.dev/post/1',
					lastError: null,
					updatedAt,
				},
				{
					id: '0198c7a2-0000-7000-8000-000000000004',
					status: 'failed',
					lastError: 'Bluesky refused the credentials',
					failureCategory: 'fix_content',
					attempts: 2,
					accountUsable: true,
					superseded: true,
				},
			],
			nextCursor: undefined,
		});

		expect(rows).toHaveLength(2);
		expect(rows[0]).toEqual({
			id: '0198c7a2-0000-7000-8000-000000000001',
			postId: '0198c7a2-0000-7000-8000-000000000002',
			socialAccountId: '0198c7a2-0000-7000-8000-000000000003',
			accountLabel: '@team.publyapp.dev',
			postExcerpt: 'Hello world',
			status: 'published',
			externalUrl: 'https://bsky.app/role/team.publyapp.dev/post/1',
			lastError: null,
			failureCategory: null,
			failureReason: null,
			attempts: 0,
			accountUsable: false,
			superseded: false,
			customized: false,
			updatedAt,
			segmentsPublished: 0,
			segmentsTotal: 1,
			postStatus: null,
			publishedCount: 0,
			destinationCount: 0,
		});
		expect(rows[1].status).toBe('failed');
		expect(rows[1].lastError).toBe('Bluesky refused the credentials');
		expect(rows[1].failureCategory).toBe('fix_content');
		expect(rows[1].attempts).toBe(2);
		expect(rows[1].accountUsable).toBe(true);
		expect(rows[1].superseded).toBe(true);
		expect(rows[1].customized).toBe(false);
	});

	test('carries the numbers a failure sentence needs', () => {
		const [row] = toTenantPublicationRows({
			data: [
				{
					id: '0198c7a2-0000-7000-8000-000000000005',
					status: 'failed',
					failureReason: 'media_missing',
					failureSegment: 2,
					failureSegmentTotal: 3,
					failureImage: 1,
				},
			],
			nextCursor: undefined,
		});

		expect(row.failureDetail).toEqual({
			segment: 2,
			segmentTotal: 3,
			image: 1,
		});
	});

	test('carries the post status and destination counts like a queue row', () => {
		const [row] = toTenantPublicationRows({
			data: [
				{
					id: '0198c7a2-0000-7000-8000-000000000006',
					postStatus: 'failed',
					publishedCount: 1,
					destinationCount: 2,
				},
			],
		});

		expect(row).toMatchObject({
			postStatus: 'failed',
			publishedCount: 1,
			destinationCount: 2,
		});
	});

	test('carries the customized flag of a destination with a rendition', () => {
		const [row] = toTenantPublicationRows({
			data: [{ id: '0198c7a2-0000-7000-8000-000000000005', customized: true }],
		});

		expect(row?.customized).toBe(true);
	});

	test('drops rows without an id and survives an empty payload', () => {
		expect(toTenantPublicationRows({ data: [{ status: 'paused' }] })).toEqual(
			[],
		);
		expect(toTenantPublicationRows(null)).toEqual([]);
		expect(toTenantPublicationRows(undefined)).toEqual([]);
	});
});

describe('tenantPublicationsQueryOptions', () => {
	test('scopes the cache key under the tenant scope factory', () => {
		const key = tenantPublicationsQueryOptions.queryKey({
			tenantId: 'tenant-1',
			statuses: ['published'],
		});

		expect(key[0]).toBe('tenant');
		expect(key).toContain(TENANT_PUBLICATIONS_QUERY_KEY[0]);
		expect(key).toContain('tenant-1');
	});

	test('fetcher hits publishing.publications.get through the tenant client', async () => {
		const get = vi
			.fn<() => Promise<{ data: unknown[]; nextCursor: null }>>()
			.mockResolvedValue({ data: [], nextCursor: null });
		mocks.getOrCreateClient.mockReturnValue({
			publishing: { publications: { get } },
		});

		const result = await tenantPublicationsQueryOptions.fetcher({
			tenantId: 'tenant-1',
			statuses: ['published', 'failed'],
			limit: 100,
		});

		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('tenant-1');
		expect(get).toHaveBeenCalledWith({
			queryParameters: {
				status: 'published,failed',
				limit: '100',
			},
		});
		expect(result).toEqual({ data: [], nextCursor: null });
	});
});

describe('invalidateTenantPublications', () => {
	test('invalidates the tenant-scoped publications family', async () => {
		const queryClient = new QueryClient();
		const invalidateQueries = vi
			.spyOn(queryClient, 'invalidateQueries')
			.mockResolvedValue(undefined);

		await invalidateTenantPublications(queryClient, 'tenant-1');

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: expect.arrayContaining([
				'tenant',
				TENANT_PUBLICATIONS_QUERY_KEY[0],
				'tenant-1',
			]),
		});
	});
});
