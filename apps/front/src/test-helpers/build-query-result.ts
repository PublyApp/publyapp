import { vi } from 'vitest';
import type { Mock } from 'vitest';

type QueryResultOverrides = Record<string, unknown>;

/**
 * Stub of a TanStack query result: no data, no error, nothing in flight,
 * `refetch` resolving. Callers override the members the surface reads.
 */
export const buildQueryResult = (overrides: QueryResultOverrides = {}) => ({
	data: undefined,
	error: null,
	isPending: false,
	isError: false,
	isFetching: false,
	refetch: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) as Mock,
	...overrides,
});

/** The same stub once the query has settled successfully. */
export const buildSettledQueryResult = (
	overrides: QueryResultOverrides = {},
) => ({
	...buildQueryResult(),
	isSuccess: true,
	...overrides,
});

/** A settled query carrying `data`, the shape every routing harness mocks. */
export const settledQuery = (data: unknown) =>
	buildSettledQueryResult({ data });
