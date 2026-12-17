import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';

let activeQueryClient: QueryClient | undefined;

/** The query client the last `createWrapper()` built, for teardown. */
export const getActiveQueryClient = (): QueryClient | undefined =>
	activeQueryClient;

/** Forget the tracked query client once its test has torn it down. */
export const clearActiveQueryClient = (): void => {
	activeQueryClient = undefined;
};

/**
 * `renderHook` wrapper backed by a fresh no-retry `QueryClient`, tracked so a
 * test can cancel its queries before unmounting.
 */
export const createWrapper = () => {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	activeQueryClient = queryClient;

	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
};

/** Render an element under a fresh `QueryClientProvider`. */
export const renderWithQueryClient = (ui: ReactNode): RenderResult => {
	const queryClient = new QueryClient();

	return render(
		<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
	);
};
