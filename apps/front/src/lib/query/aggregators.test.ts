import { describe, expect, test } from 'vitest';

import {
	aggregatorsApi,
	toAggregatorAccountRows,
	toAggregatorRows,
} from './aggregators';

describe('toAggregatorRows', () => {
	test('ItShouldTreatAnEmptyConnectionObjectAsNotConnected', () => {
		const rows = toAggregatorRows({
			aggregators: [
				{ kind: 'partner', displayName: 'Partner', connection: {} },
			],
		});

		expect(rows[0]?.connection).toBeNull();
	});

	test('ItShouldMapAConnectionWithItsHintAndStatus', () => {
		const rows = toAggregatorRows({
			aggregators: [
				{
					kind: 'partner',
					displayName: 'Partner',
					connection: { status: 'invalid', keyHint: 'a1b2', lastError: 'no' },
				},
			],
		});

		expect(rows[0]?.connection).toMatchObject({
			isActive: false,
			keyHint: 'a1b2',
			lastError: 'no',
		});
	});
});

describe('toAggregatorAccountRows', () => {
	test('ItShouldKeepTheApiSupportedAndAlreadyImportedFlags', () => {
		const rows = toAggregatorAccountRows({
			accounts: [
				{
					aggregatorAccountId: 'a1',
					provider: 'facebook',
					handle: 'Acme page',
					supported: true,
					alreadyImported: false,
					health: 'needs_reconnection',
				},
				{
					aggregatorAccountId: 'a2',
					provider: 'tiktok',
					handle: '@acme',
					supported: false,
					alreadyImported: true,
				},
			],
		});

		expect(rows).toEqual([
			{
				id: 'a1',
				provider: 'facebook',
				handle: 'Acme page',
				supported: true,
				alreadyImported: false,
				failureReason: 'aggregator_needs_reconnection',
			},
			{
				id: 'a2',
				provider: 'tiktok',
				handle: '@acme',
				supported: false,
				alreadyImported: true,
				failureReason: null,
			},
		]);
	});

	test('ItShouldDropARowWithoutAnAggregatorId', () => {
		expect(
			toAggregatorAccountRows({
				accounts: [{ provider: 'facebook', handle: 'Acme page' }],
			}),
		).toEqual([]);
	});

	test('ItShouldNestTheAccountsKeyUnderTheListFamily', () => {
		expect(
			aggregatorsApi.accounts.getKey({ tenantId: 't1', kind: 'partner' }),
		).toEqual([
			'tenant',
			'tenant-aggregators',
			'accounts',
			{ tenantId: 't1', kind: 'partner' },
		]);
	});
});
