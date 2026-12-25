import { afterEach, describe, expect, test, vi } from 'vitest';

import { buildCustomFetch, getClientManager } from './client-manager';

// The guard sits in front of client construction; a fixed base URL keeps the
// runtime env out of this unit test.
vi.mock('../env', () => ({
	getPublicEnv: () => ({ apiBaseUrl: 'https://api.example.test' }),
	getServerEnv: () => ({ apiBaseUrl: 'https://api.example.test' }),
}));

describe('buildCustomFetch', () => {
	test('passes an attempt cancellation signal to the underlying request', async () => {
		const controller = new AbortController();
		let receivedSignal: AbortSignal | null | undefined;
		const fetchImpl = vi.fn<
			(_input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
		>(async (_input, init) => {
			receivedSignal = init?.signal;
			return new Response(null, { status: 204 });
		});
		const request = buildCustomFetch({
			apiBaseUrl: 'https://api.example.test',
			fetchImpl,
			getSessionToken: () => undefined,
			signal: controller.signal,
		});

		await request('/auth/redirect-code');

		expect(fetchImpl).toHaveBeenCalledTimes(1);
		expect(receivedSignal).toBe(controller.signal);
	});
});

describe('getOrCreateClient tenant guard', () => {
	afterEach(() => {
		getClientManager().clearClients();
	});

	test('throws when the tenant id is missing, empty or blank', () => {
		const manager = getClientManager();

		expect(() => manager.getOrCreateClient(undefined)).toThrow(
			'tenantId is required to create tenant-scoped client',
		);
		expect(() => manager.getOrCreateClient('')).toThrow(
			'tenantId is required to create tenant-scoped client',
		);
		expect(() => manager.getOrCreateClient('   ')).toThrow(
			'tenantId is required to create tenant-scoped client',
		);
	});

	test('normalises the tenant id, so padded and bare spellings share one client', () => {
		const manager = getClientManager();
		const bare = manager.getOrCreateClient('id');

		expect(manager.getOrCreateClient(' id ')).toBe(bare);
	});
});
