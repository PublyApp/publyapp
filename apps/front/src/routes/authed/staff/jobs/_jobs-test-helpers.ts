interface MockReturning {
	mockReturnValue: (value: Record<string, unknown>) => void;
}

export interface DeadLetterDetailQueryMocks {
	useStaffDeadLetterDetailQuery: MockReturning;
	useQuery: MockReturning;
}

/**
 * Seeds both the module mock (`useStaffDeadLetterDetailQuery`) and the real
 * `useQuery` seam it wraps in `dead-letter.tsx`, so a drawer test cannot pass
 * by reading the row's cause instead of the detail query's result.
 */
export const setDeadLetterDetailQuery = (
	mocks: DeadLetterDetailQueryMocks,
	value: Record<string, unknown>,
): void => {
	mocks.useStaffDeadLetterDetailQuery.mockReturnValue(value);
	mocks.useQuery.mockReturnValue({ isError: false, ...value });
};
