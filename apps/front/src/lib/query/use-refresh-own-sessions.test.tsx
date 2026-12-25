/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, test } from 'vitest';

import {
	tenantAccountSessionsApi,
	useRefreshOwnSessions,
} from './tenant-account-sessions';

test('the refresh marks the cached sessions list of that tenant as stale', async () => {
	const client = new QueryClient();
	const key = tenantAccountSessionsApi.sessions.getKey({ tenantId: 't-1' });
	client.setQueryData(key, []);
	const { result } = renderHook(() => useRefreshOwnSessions('t-1'), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		),
	});

	await result.current();

	expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});
