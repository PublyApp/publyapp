/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { invalidateTenantPublications } from '~/lib/query/tenant-publications';
import { untypedToJson } from '~/lib/testing/untyped-node-json';

import type { UpdatePostBody } from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	patch: vi.fn<(body: UpdatePostBody) => Promise<PostDetail | undefined>>(),
	get: vi.fn<() => Promise<object>>(),
	clientFor: vi.fn<(tenantId: string) => void>(),
	delete: vi.fn<() => Promise<void>>(),
	invalidateTenantPublications: vi.fn<typeof invalidateTenantPublications>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: (tenantId: string) => ({
			posts: {
				byPostId: () => ({
					patch: mocks.patch,
					get: () => {
						mocks.clientFor(tenantId);
						return mocks.get();
					},
					delete: mocks.delete,
				}),
				post: mocks.patch,
			},
		}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

vi.mock('~/lib/query/tenant-publications', () => ({
	invalidateTenantPublications: mocks.invalidateTenantPublications,
}));

import {
	clearActiveQueryClient,
	createWrapper,
	getActiveQueryClient,
} from '~/test-helpers/create-query-wrapper';

import type {
	FindPostsForTenantResponse,
	PostDetail,
} from '@org/client-ts/models/index';

import {
	buildFindTenantPostsQueryParameters,
	toTenantPostRows,
	toTenantPostDetails,
	savePost,
	readCreatedSegments,
	useSavePostMutation,
	useDeleteTenantPostMutation,
	tenantPostCrumbQuery,
	tenantPostDetailsQueryOptions,
	selectTenantPostCrumbName,
} from './tenant-posts';

/** The scheduled-publications router family; the invalidation is tenant-wide. */
const SCHEDULED_PUBLICATIONS_FAMILY = 'tenant-scheduled-publications';

afterEach(async () => {
	await getActiveQueryClient()?.cancelQueries();
	cleanup();
	clearActiveQueryClient();
});

beforeEach(() => {
	vi.clearAllMocks();
	mocks.patch.mockResolvedValue({
		id: '11111111-1111-7111-8111-111111111111',
		body: 'Updated body',
		projectId: null,
		status: 'draft',
		createdByUserId: '22222222-2222-7222-8222-222222222222',
		createdAt: new Date('2026-01-01T00:00:00Z'),
		updatedAt: new Date('2026-01-02T00:00:00Z'),
	});
	mocks.delete.mockResolvedValue(undefined);
	mocks.invalidateTenantPublications.mockResolvedValue(undefined);
});

describe('tenant-posts helpers', () => {
	test('drops empty q and maps size to limit', () => {
		const params = buildFindTenantPostsQueryParameters({
			q: '  ',
			size: 20,
			sortId: 'created_at',
			sortOrder: 'desc',
		});

		expect(params).toEqual({
			sortId: 'created_at',
			sortOrder: 'desc',
			limit: '20',
		});
		expect(params.q).toBeUndefined();
	});

	test('preserves non-empty q and cursor', () => {
		const params = buildFindTenantPostsQueryParameters({
			q: 'hello',
			cursor: 'abc-123',
			size: 10,
			sortId: 'updated_at',
			sortOrder: 'asc',
		});

		expect(params.q).toBe('hello');
		expect(params.cursor).toBe('abc-123');
		expect(params.limit).toBe('10');
	});

	test('maps undefined size to undefined limit', () => {
		const params = buildFindTenantPostsQueryParameters({});
		expect(params.limit).toBeUndefined();
	});

	test('toTenantPostRows filters malformed rows and truncates no further than server preview', () => {
		const rows = toTenantPostRows({
			data: [
				{
					id: '11111111-1111-7111-8111-111111111111',
					bodyPreview: 'hello',
					status: 'draft',
					projectId: null,
					createdByUserId: '22222222-2222-7222-8222-222222222222',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				{
					id: null,
					bodyPreview: 'no-id',
				},
				{
					id: '33333333-3333-7333-8333-333333333333',
					bodyPreview: '',
				},
			],
		} as FindPostsForTenantResponse);

		expect(rows).toHaveLength(1);
		expect(rows[0].excerpt).toBe('hello');
		expect(rows[0].id).toBe('11111111-1111-7111-8111-111111111111');
	});

	test('toTenantPostRows handles null/undefined input', () => {
		expect(toTenantPostRows(null)).toEqual([]);
		expect(toTenantPostRows(undefined)).toEqual([]);
	});

	test('toTenantPostDetails returns null for missing id or body', () => {
		expect(
			toTenantPostDetails({
				id: '11111111-1111-7111-8111-111111111111',
				body: null,
			} as PostDetail),
		).toBeNull();
		expect(
			toTenantPostDetails({
				id: null,
				body: 'has body',
			} as PostDetail),
		).toBeNull();
		expect(toTenantPostDetails(null)).toBeNull();
	});

	test('toTenantPostDetails maps fields correctly', () => {
		const details = toTenantPostDetails({
			id: '11111111-1111-7111-8111-111111111111',
			body: 'Test body',
			projectId: '22222222-2222-7222-8222-222222222222',
			status: 'draft',
			createdByUserId: '33333333-3333-7333-8333-333333333333',
			createdAt: new Date('2026-01-01T00:00:00Z'),
			updatedAt: new Date('2026-01-02T00:00:00Z'),
		} as PostDetail);

		expect(details).not.toBeNull();
		expect(details!.id).toBe('11111111-1111-7111-8111-111111111111');
		expect(details!.body).toBe('Test body');
		expect(details!.projectId).toBe('22222222-2222-7222-8222-222222222222');
		expect(details!.status).toBe('draft');
	});
});

describe('thread segments', () => {
	const POST_ID = '11111111-1111-7111-8111-111111111111';
	const TENANT_ID = '22222222-2222-7222-8222-222222222222';

	test('toTenantPostDetails maps follow-up segments and the published count', () => {
		const details = toTenantPostDetails({
			id: POST_ID,
			body: 'one',
			segments: [
				{ id: 'seg-2', number: 2, body: 'two' },
				{ id: 'seg-3', number: 3, body: 'three', images: [] },
			],
			publishedSegmentCount: 2,
		} as PostDetail);

		expect(details?.segments).toEqual([
			{ id: 'seg-2', number: 2, body: 'two', images: [] },
			{ id: 'seg-3', number: 3, body: 'three', images: [] },
		]);
		expect(details?.publishedSegmentCount).toBe(2);
	});

	test('a plain post maps to no segments and none published', () => {
		const details = toTenantPostDetails({
			id: POST_ID,
			body: 'one',
		} as PostDetail);

		expect(details?.segments).toEqual([]);
		expect(details?.publishedSegmentCount).toBe(0);
	});

	test('savePost names the stored segment each follow-up continues, null for a new one', async () => {
		await savePost({
			postId: POST_ID,
			body: 'Updated body',
			projectId: null,
			segments: ['four', 'brand new'],
			segmentIds: ['seg-4', undefined],
			tenantId: TENANT_ID,
		});

		const ids = untypedToJson(mocks.patch.mock.calls[0]?.[0].segmentIds);
		expect(ids).toEqual(['seg-4', null]);
	});

	test('a created thread answers with the stored id of each follow-up (images attach to it)', async () => {
		mocks.patch.mockResolvedValue({ id: POST_ID });
		mocks.get.mockResolvedValue({
			id: POST_ID,
			body: 'one',
			segments: [
				{ id: 'seg-2', number: 2, body: 'two' },
				{ id: 'seg-3', number: 3, body: 'three' },
			],
		});

		const created = await savePost({
			body: 'one',
			projectId: null,
			segments: ['two', 'three'],
			tenantId: TENANT_ID,
		});

		expect(created.segments.map((segment) => segment.id)).toEqual([
			'seg-2',
			'seg-3',
		]);
	});

	test('a plain post is created without a second read', async () => {
		mocks.patch.mockResolvedValue({ id: POST_ID });

		const created = await savePost({
			body: 'one',
			projectId: null,
			tenantId: TENANT_ID,
		});

		expect(mocks.get).not.toHaveBeenCalled();
		expect(created.segments).toEqual([]);
	});

	test('a failed read of the created follow-ups never fails the save (a retry would create a second post)', async () => {
		mocks.patch.mockResolvedValue({ id: POST_ID });
		mocks.get.mockRejectedValue(new Error('offline'));

		const created = await savePost({
			body: 'one',
			projectId: null,
			segments: ['two'],
			tenantId: TENANT_ID,
		});

		expect(created.id).toBe(POST_ID);
		expect(created.segments).toEqual([]);
	});

	test('a create whose follow-up read-back hits a 401 still answers with the created id (m2)', async () => {
		mocks.patch.mockResolvedValue({ id: POST_ID });
		const ended = Object.assign(new Error('unauthorized'), {
			responseStatusCode: 401,
		});
		mocks.get.mockRejectedValue(ended);

		const created = await savePost({
			body: 'one',
			projectId: null,
			segments: ['two'],
			tenantId: TENANT_ID,
		});

		expect(created.id).toBe(POST_ID);
		expect(created.segmentsReadError).toBe(ended);
	});

	test('an ended session is not "no segments": the 401 reaches the caller (m2)', async () => {
		mocks.patch.mockResolvedValue({ id: POST_ID });
		mocks.get.mockRejectedValue(
			Object.assign(new Error('unauthorized'), { responseStatusCode: 401 }),
		);

		await expect(readCreatedSegments(TENANT_ID, POST_ID)).rejects.toThrow(
			'unauthorized',
		);
	});

	test('savePost leaves segments out of the patch when none are given', async () => {
		await savePost({
			postId: POST_ID,
			body: 'Updated body',
			projectId: null,
			tenantId: TENANT_ID,
		});

		expect(mocks.patch.mock.calls[0]?.[0].segments).toBeUndefined();
	});

	test('savePost sends every follow-up as typed (a blank one is flagged by the server, never dropped), and [] clears them', async () => {
		await savePost({
			postId: POST_ID,
			body: 'Updated body',
			projectId: null,
			segments: ['two', '  ', 'three'],
			tenantId: TENANT_ID,
		});
		await savePost({
			postId: POST_ID,
			body: 'Updated body',
			projectId: null,
			segments: [],
			tenantId: TENANT_ID,
		});

		expect(untypedToJson(mocks.patch.mock.calls[0]?.[0].segments)).toEqual([
			'two',
			'  ',
			'three',
		]);
		expect(untypedToJson(mocks.patch.mock.calls[1]?.[0].segments)).toEqual([]);
	});
});

describe('useSavePostMutation invalidation coherence', () => {
	test('invalidates scheduled-publication windows for the saved tenant', async () => {
		createWrapper();
		const queryClient = getActiveQueryClient() as QueryClient;
		const invalidateQueriesSpy = vi
			.spyOn(queryClient, 'invalidateQueries')
			.mockResolvedValue(undefined);

		const { result } = renderHook(() => useSavePostMutation(), {
			wrapper: ({ children }) =>
				createElement(QueryClientProvider, { client: queryClient }, children),
		});

		await result.current.mutateAsync({
			postId: '11111111-1111-7111-8111-111111111111',
			body: 'Updated body',
			projectId: null,
			tenantId: 'tenant-1',
		});

		await waitFor(() => {
			const calls = invalidateQueriesSpy.mock.calls;
			const scheduledCall = calls.find(([arg]) => {
				const key = (arg as { queryKey?: unknown[] })?.queryKey;
				return (
					Array.isArray(key) && key.includes(SCHEDULED_PUBLICATIONS_FAMILY)
				);
			});
			expect(scheduledCall).toBeDefined();
		});
	});

	test('invalidates the tenant-publications history for the saved tenant', async () => {
		createWrapper();
		const queryClient = getActiveQueryClient() as QueryClient;

		const { result } = renderHook(() => useSavePostMutation(), {
			wrapper: ({ children }) =>
				createElement(QueryClientProvider, { client: queryClient }, children),
		});

		await result.current.mutateAsync({
			postId: '11111111-1111-1111-1111-111111111111',
			body: 'Updated body',
			projectId: null,
			tenantId: 'tenant-1',
		});

		await waitFor(() => {
			expect(mocks.invalidateTenantPublications).toHaveBeenCalledWith(
				queryClient,
				'tenant-1',
			);
		});
	});

	test('keeps invalidating the existing tenant-posts list and detail families', async () => {
		createWrapper();
		const queryClient = getActiveQueryClient() as QueryClient;
		const invalidateQueriesSpy = vi
			.spyOn(queryClient, 'invalidateQueries')
			.mockResolvedValue(undefined);

		const { result } = renderHook(() => useSavePostMutation(), {
			wrapper: ({ children }) =>
				createElement(QueryClientProvider, { client: queryClient }, children),
		});

		await result.current.mutateAsync({
			postId: '11111111-1111-7111-8111-111111111111',
			body: 'Updated body',
			projectId: null,
			tenantId: 'tenant-1',
		});

		await waitFor(() => {
			const calls = invalidateQueriesSpy.mock.calls;
			const postsCall = calls.find(([arg]) => {
				const key = (arg as { queryKey?: unknown[] })?.queryKey;
				return (
					Array.isArray(key) &&
					key.includes('tenant-posts') &&
					!key.includes('detail') &&
					!key.includes(SCHEDULED_PUBLICATIONS_FAMILY)
				);
			});
			const detailCall = calls.find(([arg]) => {
				const key = (arg as { queryKey?: unknown[] })?.queryKey;
				return Array.isArray(key) && key.includes('detail');
			});
			expect(postsCall).toBeDefined();
			expect(detailCall).toBeDefined();
		});
	});

	test('invalidates the tenant-publications history for the deleted tenant', async () => {
		createWrapper();
		const queryClient = getActiveQueryClient() as QueryClient;

		const { result } = renderHook(() => useDeleteTenantPostMutation(), {
			wrapper: ({ children }) =>
				createElement(QueryClientProvider, { client: queryClient }, children),
		});

		await result.current.mutateAsync({
			postId: '11111111-1111-1111-1111-111111111111',
			tenantId: 'tenant-1',
		});

		await waitFor(() => {
			expect(mocks.invalidateTenantPublications).toHaveBeenCalledWith(
				queryClient,
				'tenant-1',
			);
		});
	});

	test('keeps invalidating scheduled-publication windows for the deleted tenant', async () => {
		createWrapper();
		const queryClient = getActiveQueryClient() as QueryClient;
		const invalidateQueriesSpy = vi
			.spyOn(queryClient, 'invalidateQueries')
			.mockResolvedValue(undefined);

		const { result } = renderHook(() => useDeleteTenantPostMutation(), {
			wrapper: ({ children }) =>
				createElement(QueryClientProvider, { client: queryClient }, children),
		});

		await result.current.mutateAsync({
			postId: '11111111-1111-1111-1111-111111111111',
			tenantId: 'tenant-1',
		});

		await waitFor(() => {
			const scheduledCall = invalidateQueriesSpy.mock.calls.find(([arg]) => {
				const key = (arg as { queryKey?: unknown[] })?.queryKey;
				return (
					Array.isArray(key) && key.includes(SCHEDULED_PUBLICATIONS_FAMILY)
				);
			});
			expect(scheduledCall).toBeDefined();
		});
	});
});

describe('post breadcrumb (#2410)', () => {
	afterEach(() => {
		mocks.clientFor.mockClear();
	});

	test('uses the page query key and fetches for the given tenant', async () => {
		mocks.get.mockResolvedValue({ id: 'post-1', body: 'x' });

		const { queryKey, queryFn } = tenantPostCrumbQuery(
			{ postId: 'post-1' },
			{ tenantId: 'tenant-1' },
		);
		await queryFn();

		expect(queryKey).toEqual(
			tenantPostDetailsQueryOptions.queryKey({
				postId: 'post-1',
				tenantId: 'tenant-1',
			}),
		);
		expect(mocks.clientFor).toHaveBeenCalledWith('tenant-1');
	});

	test('names the post by the first line of its body, shortened', () => {
		expect(
			selectTenantPostCrumbName({ id: 'p', body: `${'a'.repeat(200)}\nnext` }),
		).toBe(`${'a'.repeat(59)}…`);
		expect(selectTenantPostCrumbName({ id: 'p', body: 'one\ntwo' })).toBe(
			'one',
		);
	});
});
