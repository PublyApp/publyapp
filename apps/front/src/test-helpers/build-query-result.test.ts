import { describe, expect, test } from 'vitest';

import {
	buildQueryResult,
	buildSettledQueryResult,
	settledQuery,
} from './build-query-result';

describe('buildQueryResult', () => {
	test('defaults to an idle, error-free result without isSuccess', async () => {
		const query = buildQueryResult();

		expect(query).toMatchObject({
			data: undefined,
			error: null,
			isPending: false,
			isError: false,
			isFetching: false,
		});
		expect(query).not.toHaveProperty('isSuccess');
		await expect(query.refetch()).resolves.toBeUndefined();
		expect(query.refetch).toHaveBeenCalledTimes(1);
	});

	test('applies overrides over the defaults', () => {
		expect(
			buildQueryResult({ isPending: true, isFetching: true, data: 'payload' }),
		).toMatchObject({
			isPending: true,
			isFetching: true,
			data: 'payload',
			isError: false,
		});
	});
});

describe('buildSettledQueryResult', () => {
	test('adds isSuccess and lets overrides win', () => {
		expect(buildSettledQueryResult()).toMatchObject({ isSuccess: true });
		expect(
			buildSettledQueryResult({ isSuccess: false, isPending: true }),
		).toMatchObject({ isSuccess: false, isPending: true });
	});
});

describe('settledQuery', () => {
	test('carries the data and reports success', () => {
		const query = settledQuery([{ id: 'one' }]);

		expect(query).toMatchObject({
			data: [{ id: 'one' }],
			isSuccess: true,
			isPending: false,
			isError: false,
			isFetching: false,
			error: null,
		});
	});
});
