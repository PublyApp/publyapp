import { describe, expect, test, vi } from 'vitest';

import type { ApiClient } from '@org/client-ts/apiClient';

import { needsReconnectAccountsApi } from './needs-reconnect-accounts';

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: vi.fn<(tenantId: string) => ApiClient>(),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

describe('needsReconnectAccountsApi', () => {
	test('keys each tenant entry under the family', () => {
		expect(
			needsReconnectAccountsApi.list.getKey({ tenantId: 'tenant-42' }),
		).toEqual([
			'tenant',
			'needs-reconnect-accounts',
			'list',
			{ tenantId: 'tenant-42' },
		]);
	});

	test('is session-stable per tenant', () => {
		expect(
			needsReconnectAccountsApi.list.getOptions({ tenantId: 'tenant-42' })
				.staleTime,
		).toBe(Infinity);
	});
});
