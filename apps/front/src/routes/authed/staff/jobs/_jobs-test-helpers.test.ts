import { describe, expect, test, vi } from 'vitest';

import { setDeadLetterDetailQuery } from './_jobs-test-helpers';

const buildMocks = () => ({
	useStaffDeadLetterDetailQuery: {
		mockReturnValue: vi.fn<(value: Record<string, unknown>) => void>(),
	},
	useQuery: {
		mockReturnValue: vi.fn<(value: Record<string, unknown>) => void>(),
	},
});

describe('setDeadLetterDetailQuery', () => {
	test('seeds the module mock and the real useQuery seam with the same value', () => {
		const mocks = buildMocks();
		const value = { data: { lastError: 'boom' }, isPending: false };

		setDeadLetterDetailQuery(mocks, value);

		expect(
			mocks.useStaffDeadLetterDetailQuery.mockReturnValue,
		).toHaveBeenCalledWith(value);
		expect(mocks.useQuery.mockReturnValue).toHaveBeenCalledWith({
			isError: false,
			...value,
		});
	});

	test('keeps an explicit isError from the value', () => {
		const mocks = buildMocks();

		setDeadLetterDetailQuery(mocks, { data: null, isError: true });

		expect(mocks.useQuery.mockReturnValue).toHaveBeenCalledWith({
			isError: true,
			data: null,
		});
	});
});
