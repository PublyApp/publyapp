import { describe, expect, test, vi } from 'vitest';
import type { QueryDisplayQuery } from '~/components/query-display';

import { fakeQuery } from './fake-query';

describe('fakeQuery', () => {
	test('defaults to a settled flag set with no data and a refetch spy', () => {
		const query = fakeQuery();

		expect(query).toEqual({
			isPending: false,
			isLoading: false,
			isFetching: false,
			isError: false,
			error: null,
			data: undefined,
			refetch: expect.any(Function),
		});
	});

	test('applies overrides over the defaults', () => {
		const refetch = vi.fn<QueryDisplayQuery['refetch']>();

		expect(
			fakeQuery({ isError: true, error: new Error('boom'), refetch }),
		).toMatchObject({
			isError: true,
			error: new Error('boom'),
			refetch,
		});
	});
});
