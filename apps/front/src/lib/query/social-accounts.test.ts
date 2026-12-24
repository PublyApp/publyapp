import { describe, expect, it } from 'vitest';

import { toSocialAccountRows } from './social-accounts';

describe('toSocialAccountRows', () => {
	it('ItShouldMapWireStatusToSpecTonesGreenOrangeGrey', () => {
		const rows = toSocialAccountRows({
			// Real C2 wrapper shape: CursorPaginatedResult serialises as { data, nextCursor }.
			data: [
				{
					id: 'a1',
					provider: 'bluesky',
					externalAccountId: 'did:plc:a1',
					displayHandle: '@team.bsky.social',
					status: 'active',
					lastSuccessAt: '2026-08-25T10:00:00Z',
					lastError: null,
					projectIds: [],
				},
				{
					id: 'a2',
					provider: 'bluesky',
					externalAccountId: 'did:plc:a2',
					displayHandle: '@old.bsky.social',
					status: 'needs_reconnect',
					lastSuccessAt: null,
					lastError: 'Invalid credentials',
					projectIds: ['p1'],
				},
				{
					id: 'a3',
					provider: 'bluesky',
					externalAccountId: 'did:plc:a3',
					displayHandle: '@gone.bsky.social',
					status: 'revoked',
					lastSuccessAt: null,
					lastError: null,
					projectIds: [],
				},
			],
			nextCursor: null,
		});

		expect(rows.map((row) => row.tone)).toEqual([
			'success',
			'warning',
			'neutral',
		]);
		expect(rows[0]?.statusLabelKey).toBe('settings:status-active');
		expect(rows[1]?.statusLabelKey).toBe('settings:status-needs-reconnect');
		expect(rows[1]?.lastSuccessAt).toBeNull();
		expect(rows[1]?.projectIds).toEqual(['p1']);
		expect(rows[2]?.statusLabelKey).toBe('settings:status-revoked');
	});

	it('ItShouldReturnEmptyArrayForMissingResponse', () => {
		expect(toSocialAccountRows(undefined)).toEqual([]);
		expect(toSocialAccountRows(null)).toEqual([]);
	});

	it('ItShouldParseLastSuccessAtIntoADate', () => {
		const rows = toSocialAccountRows({
			data: [
				{
					id: 'a1',
					provider: 'bluesky',
					externalAccountId: 'did:plc:x',
					displayHandle: '@x.bsky.social',
					status: 'active',
					lastSuccessAt: '2026-01-02T03:04:05Z',
					lastError: null,
					projectIds: [],
				},
			],
			nextCursor: null,
		});

		expect(rows[0]?.lastSuccessAt).toBeInstanceOf(Date);
		expect(rows[0]?.lastSuccessAt?.toISOString()).toBe(
			'2026-01-02T03:04:05.000Z',
		);
	});

	it('ItShouldReadTheDefaultVisibilityAndFallBackToPublic', () => {
		const rows = toSocialAccountRows({
			data: [
				{ id: 'm1', provider: 'mastodon', defaultVisibility: 'unlisted' },
				{ id: 'm2', provider: 'pixelfed', defaultVisibility: 'private' },
				{ id: 'm3', provider: 'mastodon', defaultVisibility: 'direct' },
				{ id: 'b1', provider: 'bluesky' },
			],
			nextCursor: null,
		});

		expect(rows.map((row) => row.defaultVisibility)).toEqual([
			'unlisted',
			'private',
			'public',
			'public',
		]);
	});

	it('ItShouldMapTheDeliveryRouteAndAggregatorKind', () => {
		const rows = toSocialAccountRows({
			data: [
				{
					id: 'f1',
					provider: 'facebook',
					deliveryRoute: 'aggregator',
					aggregatorKind: 'zernio',
				},
				{ id: 'b1', provider: 'bluesky', deliveryRoute: 'native' },
				{ id: 'b2', provider: 'bluesky' },
				{ id: 'b3', provider: 'bluesky', aggregatorKind: '' },
			],
			nextCursor: null,
		});

		expect(rows.map((row) => row.deliveryRoute)).toEqual([
			'aggregator',
			'native',
			'native',
			'native',
		]);
		expect(rows.map((row) => row.aggregatorKind)).toEqual([
			'zernio',
			null,
			null,
			null,
		]);
	});

	it('ItShouldExposeTheAggregatorAccountIdAndTheCauseOfAnImportedRow', () => {
		const rows = toSocialAccountRows({
			data: [
				{
					id: 'f1',
					provider: 'facebook',
					externalAccountId: 'zr-1',
					deliveryRoute: 'aggregator',
					aggregatorKind: 'zernio',
					lastError: 'Zernio says the page was disconnected',
				},
				{
					id: 'b1',
					provider: 'bluesky',
					externalAccountId: 'did:plc:abc',
					deliveryRoute: 'native',
				},
			],
			nextCursor: null,
		});

		expect(rows.map((row) => row.aggregatorAccountId)).toEqual(['zr-1', null]);
		expect(rows.map((row) => row.lastError)).toEqual([
			'Zernio says the page was disconnected',
			null,
		]);
	});

	it('ItShouldMapTheFailureCodeAndLabelAPageThatCannotPostApartFromOneToReconnect', () => {
		const rows = toSocialAccountRows({
			data: [
				{
					id: 'f1',
					status: 'needs_reconnect',
					deliveryRoute: 'aggregator',
					failureReason: 'aggregator_cannot_post',
				},
				{
					id: 'f2',
					status: 'needs_reconnect',
					deliveryRoute: 'aggregator',
					failureReason: 'aggregator_needs_reconnection',
				},
				{ id: 'b1', status: 'needs_reconnect' },
			],
			nextCursor: null,
		});

		expect(rows.map((row) => row.failureReason)).toEqual([
			'aggregator_cannot_post',
			'aggregator_needs_reconnection',
			null,
		]);
		expect(rows.map((row) => row.statusLabelKey)).toEqual([
			'settings:status-cannot-post',
			'settings:status-needs-reconnect',
			'settings:status-needs-reconnect',
		]);
	});
});
