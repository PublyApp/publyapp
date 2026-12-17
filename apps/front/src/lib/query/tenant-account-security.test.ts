import { QueryClient } from '@tanstack/react-query';
import { describe, expect, test, vi } from 'vitest';

// The real client over a fake fetch: the request crosses the production
// adapter and its default Kiota middleware (retry included).
vi.mock('~/lib/env', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/env')>()),
	getServerEnv: () => ({ apiBaseUrl: 'https://api.example.test' }),
}));
const stub = vi.hoisted(() => ({ fetchImpl: undefined as unknown }));
vi.mock('~/lib/api-client/client-manager', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/api-client/client-manager')>();
	return {
		...actual,
		getClientManager: () => ({
			getOrCreateClient: (tenantId: string) =>
				actual.createClient({
					getSessionToken: () => 'token',
					tenantId,
					fetchImpl: stub.fetchImpl as typeof fetch,
				}),
		}),
	};
});

import {
	buildChangePasswordBody,
	tenantAccountSecurityApi,
} from './tenant-account-security';

describe('buildChangePasswordBody', () => {
	test('carries only the two passwords, as untyped strings', () => {
		const body = buildChangePasswordBody({
			tenantId: 'tenant-1',
			currentPassword: 'old-password-1',
			newPassword: 'a-brand-new-password',
		});

		expect(Object.keys(body).sort()).toEqual([
			'currentPassword',
			'newPassword',
		]);
		expect(JSON.stringify(body)).toContain('a-brand-new-password');
		expect(JSON.stringify(body)).not.toContain('tenant-1');
	});
});

describe('changePassword mutation options', () => {
	const options = tenantAccountSecurityApi.changePassword.getOptions();

	test('collects the variables (the password) at once', () => {
		expect(options.gcTime).toBe(0);
	});

	test('leaves every message to the page: no global error toast, no success toast', () => {
		expect(options.meta).toEqual({
			silentSuccess: true,
			skipGlobalErrorHandler: true,
		});
	});
});

describe('changePassword over a rate-limited API', () => {
	test('sends the password once on a 429, whatever Retry-After says', async () => {
		const fetchImpl = vi.fn<typeof fetch>(
			async () =>
				new Response(
					JSON.stringify({ status: 429, translationKey: 'too-many-requests' }),
					{
						status: 429,
						headers: {
							'content-type': 'application/problem+json',
							'retry-after': '1',
						},
					},
				),
		);
		stub.fetchImpl = fetchImpl;

		await expect(
			tenantAccountSecurityApi.changePassword.getOptions().mutationFn?.(
				{
					tenantId: 'tenant-1',
					currentPassword: 'old-password-1',
					newPassword: 'a-brand-new-password',
				},
				{ client: new QueryClient(), meta: undefined, mutationKey: undefined },
			) as Promise<unknown>,
		).rejects.toBeDefined();
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});
});
