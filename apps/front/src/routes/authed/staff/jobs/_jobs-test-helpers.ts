interface MockReturning {
	mockReturnValue: (value: Record<string, unknown>) => void;
}

export interface DeadLetterDetailQueryMocks {
	useQuery: MockReturning;
}

/**
 * Seeds the `useQuery` seam that the local detail hook in `dead-letter.tsx`
 * wraps (that hook is not exported, so only `useQuery` can be mocked), so a drawer test cannot pass
 * by reading the row's cause instead of the detail query's result.
 */
export const setDeadLetterDetailQuery = (
	mocks: DeadLetterDetailQueryMocks,
	value: Record<string, unknown>,
): void => {
	mocks.useQuery.mockReturnValue({ isError: false, ...value });
};
