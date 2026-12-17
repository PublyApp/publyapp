import { vi } from 'vitest';
import type { QueryDisplayQuery } from '~/components/query-display';

/**
 * The `query` prop of `QueryDisplay` and its consumers: nothing in flight, no
 * error, no data, `refetch` a spy. Callers override what the surface reads.
 */
export const fakeQuery = (
	overrides: Partial<QueryDisplayQuery> = {},
): QueryDisplayQuery => ({
	isPending: false,
	isLoading: false,
	isFetching: false,
	isError: false,
	error: null,
	data: undefined,
	refetch: vi.fn<QueryDisplayQuery['refetch']>(),
	...overrides,
});
