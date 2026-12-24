import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

import type { GetPublishTargetsForTenantResponse } from '@org/client-ts/models/index';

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

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	invalidateTenantPublishTargets,
	tenantPublishTargetsQueryOptions,
	TENANT_PUBLISH_TARGETS_QUERY_KEY,
	toAttachLimits,
	toTenantPublishTargets,
	useTenantPublishTargetsQuery,
} from '~/lib/query/tenant-publish-targets';

beforeEach(() => {
	vi.clearAllMocks();
});

describe('TENANT_PUBLISH_TARGETS_QUERY_KEY', () => {
	test('is a stable, unscoped key base', () => {
		expect([...TENANT_PUBLISH_TARGETS_QUERY_KEY]).toEqual([
			'tenant-publish-targets',
		]);
	});
});

describe('toTenantPublishTargets', () => {
	const guid = (seed: number) =>
		`01890a5d-ac96-774b-bcce-${seed.toString().padStart(12, '0')}`;

	/** The wire can carry shapes the generated types promise never to send;
	 * the mapper must survive them. structuredClone strips type narrowing so
	 * the noise enters exactly as it would off the network; the assertion is
	 * the deliberate lie under test. */
	const asItems = (items: unknown): GetPublishTargetsForTenantResponse =>
		structuredClone({ items }) as GetPublishTargetsForTenantResponse;

	test('maps items keeping id, label and provider verbatim', () => {
		const rows = toTenantPublishTargets(
			asItems([
				{
					id: '01890a5d-ac96-774b-bcce-b302099a8057',
					label: 'Acme main',
					provider: 'bluesky',
				},
			]),
		);

		expect(rows).toEqual([
			{
				id: '01890a5d-ac96-774b-bcce-b302099a8057',
				label: 'Acme main',
				provider: 'bluesky',
				limits: null,
			},
		]);
	});

	test('carries the provider text limits through when the API sends them', () => {
		const rows = toTenantPublishTargets(
			asItems([
				{
					id: guid(3),
					label: 'Limited',
					provider: 'bluesky',
					limits: {
						textLimits: [{ unit: 'graphemes', max: 300 }],
						maxImages: 4,
						maxImageBytes: 1_000_000,
						acceptedImageContentTypes: ['image/png'],
					},
				},
			]),
		);

		expect(rows[0]?.limits).toEqual({
			textLimits: [{ unit: 'graphemes', max: 300 }],
			maxImages: 4,
			maxImageBytes: 1_000_000,
			acceptedImageContentTypes: ['image/png'],
			requiresMedia: false,
			supportsThreads: true,
			requiresText: true,
			requiresAltText: false,
			supportsVideo: false,
		});
	});

	test('reads the optional capability facts and defaults them when the wire omits them (#2184)', () => {
		const limits = {
			textLimits: [{ unit: 'utf16', max: 500 }],
			maxImages: 4,
			maxImageBytes: 15_000_000,
			acceptedImageContentTypes: ['image/jpeg'],
		};
		const rows = toTenantPublishTargets(
			asItems([
				{
					id: guid(7),
					label: 'photos',
					provider: 'pixelfed',
					limits: {
						...limits,
						requiresText: false,
						requiresAltText: true,
						supportsVideo: true,
					},
				},
				{ id: guid(8), label: 'plain', provider: 'bluesky', limits },
			]),
		);

		expect(rows[0]?.limits).toMatchObject({
			requiresText: false,
			requiresAltText: true,
			supportsVideo: true,
		});
		expect(rows[1]?.limits).toMatchObject({
			requiresText: true,
			requiresAltText: false,
			supportsVideo: false,
		});
	});

	test('keeps the new providers with their media and thread capability and a URL weight', () => {
		const rows = toTenantPublishTargets(
			asItems([
				{
					id: guid(4),
					label: 'me@pix.example',
					provider: 'pixelfed',
					limits: {
						textLimits: [{ unit: 'utf16', max: 500 }],
						maxImages: 4,
						maxImageBytes: 15_000_000,
						acceptedImageContentTypes: ['image/jpeg'],
						requiresMedia: true,
						supportsThreads: false,
					},
				},
				{
					id: guid(5),
					label: 'Release notes',
					provider: 'discord_webhook',
					limits: {
						textLimits: [{ unit: 'utf16', max: 2000 }],
						maxImages: 10,
						maxImageBytes: 8_388_608,
						acceptedImageContentTypes: ['image/png'],
						requiresMedia: false,
						supportsThreads: false,
					},
				},
				{
					id: guid(6),
					label: 'me@social.example',
					provider: 'mastodon',
					limits: {
						textLimits: [{ unit: 'characters', max: 500, urlWeight: 23 }],
						maxImages: 4,
						maxImageBytes: 16_777_216,
						acceptedImageContentTypes: ['image/png'],
					},
				},
			]),
		);

		expect(rows.map((row) => row.provider)).toEqual([
			'pixelfed',
			'discord_webhook',
			'mastodon',
		]);
		expect(rows[0]?.limits).toMatchObject({
			requiresMedia: true,
			supportsThreads: false,
		});
		expect(rows[1]?.limits?.supportsThreads).toBe(false);
		expect(rows[2]?.limits?.textLimits).toEqual([
			{ unit: 'characters', max: 500, urlWeight: 23 },
		]);
	});

	test('keeps the aggregator platforms so an imported account can be a target', () => {
		const rows = toTenantPublishTargets(
			asItems([
				{ id: guid(7), label: 'Acme page', provider: 'facebook' },
				{ id: guid(8), label: 'acme.insta', provider: 'instagram' },
			]),
		);

		expect(rows.map((row) => row.provider)).toEqual(['facebook', 'instagram']);
	});

	test('fails closed: drops rows without an id or with an unknown provider', () => {
		const rows = toTenantPublishTargets(
			asItems([
				{ id: undefined, label: 'no id', provider: 'bluesky' },
				{
					id: guid(2),
					label: 'unknown provider',
					provider: 'twitter',
				},
				null,
			]),
		);

		expect(rows).toEqual([]);
	});

	test('survives a missing payload', () => {
		expect(toTenantPublishTargets(null)).toEqual([]);
		expect(toTenantPublishTargets(undefined)).toEqual([]);
	});
});

describe('tenantPublishTargetsQueryOptions', () => {
	test('fetcher passes the project scope filter to the publish-targets endpoint', async () => {
		const get = vi
			.fn<
				(config?: {
					queryParameters?: { projectId?: string };
				}) => Promise<GetPublishTargetsForTenantResponse>
			>()
			.mockResolvedValue({ items: [] });
		mocks.getOrCreateClient.mockReturnValue({
			publishing: { publishTargets: { get } },
		});
		const tenantId = '11111111-1111-1111-1111-111111111111';
		const projectId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

		await tenantPublishTargetsQueryOptions.fetcher({
			tenantId,
			projectId,
		});

		expect(mocks.getOrCreateClient).toHaveBeenCalledWith(tenantId);
		expect(get).toHaveBeenCalledWith({
			queryParameters: { projectId },
		});
	});

	test('fetcher omits the project filter for personal drafts', async () => {
		const get = vi
			.fn<
				(config?: {
					queryParameters?: { projectId?: string };
				}) => Promise<GetPublishTargetsForTenantResponse>
			>()
			.mockResolvedValue({ items: [] });
		mocks.getOrCreateClient.mockReturnValue({
			publishing: { publishTargets: { get } },
		});

		await tenantPublishTargetsQueryOptions.fetcher({
			tenantId: '11111111-1111-1111-1111-111111111111',
			projectId: null,
		});

		expect(get).toHaveBeenCalledWith({});
	});
});

describe('invalidateTenantPublishTargets', () => {
	const tenantId = '11111111-1111-1111-1111-111111111111';

	// The composer and the drafts loader always pass `projectId` (null included),
	// so the cached entry's real key ends with the variables: the helper must
	// reach it, not only the bare tenant key.
	test('marks stale the entry a composer holds for a null project', async () => {
		const qc = new QueryClient();
		const key = tenantPublishTargetsQueryOptions.queryKey({
			tenantId,
			projectId: null,
		});
		qc.setQueryData(key, { items: [] });

		await invalidateTenantPublishTargets(qc, tenantId);

		expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
	});

	test('marks stale the entries of a project and of another project too', async () => {
		const qc = new QueryClient();
		const keys = ['p1', 'p2'].map((projectId) =>
			tenantPublishTargetsQueryOptions.queryKey({ tenantId, projectId }),
		);
		for (const key of keys) {
			qc.setQueryData(key, { items: [] });
		}

		await invalidateTenantPublishTargets(qc, tenantId);

		for (const key of keys) {
			expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
		}
	});

	test('leaves another organisation untouched', async () => {
		const qc = new QueryClient();
		const other = tenantPublishTargetsQueryOptions.queryKey({
			tenantId: '22222222-2222-2222-2222-222222222222',
			projectId: null,
		});
		qc.setQueryData(other, { items: [] });

		await invalidateTenantPublishTargets(qc, tenantId);

		expect(qc.getQueryState(other)?.isInvalidated).toBe(false);
	});
});

describe('useTenantPublishTargetsQuery', () => {
	test('is exported for the composer block', () => {
		expect(useTenantPublishTargetsQuery).toBeTypeOf('function');
	});
});

describe('toAttachLimits', () => {
	test('maps the server attach-time caps and is null when absent', () => {
		expect(
			toAttachLimits({
				items: [],
				attachLimits: {
					maxImages: 4,
					maxImageBytes: 1_000_000,
					acceptedImageContentTypes: ['image/png'],
				},
			} as GetPublishTargetsForTenantResponse),
		).toEqual({
			maxImages: 4,
			maxImageBytes: 1_000_000,
			acceptedImageContentTypes: ['image/png'],
		});
		expect(toAttachLimits(undefined)).toBeNull();
	});
});
