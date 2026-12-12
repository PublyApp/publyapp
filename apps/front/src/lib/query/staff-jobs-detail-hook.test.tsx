/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';

import type { ApiClient } from '@org/client-ts/apiClient';

const mocks = vi.hoisted(() => ({
	getOrCreateStaffClient: vi.fn<() => DeepPartial<ApiClient>>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: mocks.getOrCreateStaffClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	staffJobsApi,
	useStaffDeadLetterDetailsQuery,
} from '~/lib/query/staff-jobs';

type DeadLetterItem = ReturnType<
	ApiClient['staff']['jobs']['deadLetter']['byDeadLetterId']
>;

const setup = () => {
	const get = vi
		.fn<DeadLetterItem['get']>()
		.mockResolvedValue({ detail: { id: 'dl-1' } });
	const byDeadLetterId = vi
		.fn<(deadLetterId: string) => { get: typeof get }>()
		.mockReturnValue({ get });
	mocks.getOrCreateStaffClient.mockReturnValue({
		staff: { jobs: { deadLetter: { byDeadLetterId } } },
	});
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
	return { get, queryClient, wrapper };
};

describe('useStaffDeadLetterDetailsQuery', () => {
	test('does not fetch while no row is inspected', () => {
		const { get, queryClient, wrapper } = setup();

		renderHook(() => useStaffDeadLetterDetailsQuery(undefined), { wrapper });

		expect(get).not.toHaveBeenCalled();
		expect(queryClient.getQueryCache().getAll()).toHaveLength(1);
	});

	test('fetches once under the declaration key for the inspected id', async () => {
		const { get, queryClient, wrapper } = setup();

		const { result } = renderHook(
			() => useStaffDeadLetterDetailsQuery('dl-1'),
			{
				wrapper,
			},
		);

		await waitFor(() => {
			expect(result.current.data).toEqual({ id: 'dl-1' });
		});
		expect(get).toHaveBeenCalledTimes(1);
		expect(
			queryClient.getQueryData(
				staffJobsApi.deadLetterDetail.getKey({ deadLetterId: 'dl-1' }),
			),
		).toEqual({ id: 'dl-1' });
	});
});
