import { createUntypedString } from '@microsoft/kiota-abstractions';
import { describe, expect, test, vi } from 'vitest';

// The server env must be set before lib/env.ts is first imported.
process.env.SERVER_API_BASE_URL = 'https://api.example.test';

import { createClient } from './client-manager';

/**
 * #2873: Kiota's default retry handler re-sent every request, POST included,
 * up to 3 times after a 429, 503 or 504 (waits of up to 180 s, a secret or a
 * one-time creation sent again). `buildClient` turns that handler off; reads
 * are retried by TanStack Query only (`shouldRetryQuery` in router.tsx).
 */
describe('client factory retry rule', () => {
	const problem = (status: number) => () =>
		Promise.resolve(
			new Response(JSON.stringify({ status }), {
				headers: { 'Content-Type': 'application/problem+json' },
				status,
			}),
		);

	test.each([429, 503, 504])(
		'a POST answered %i is sent exactly once and the error reaches the caller',
		async (status) => {
			const fetchImpl = vi.fn<() => Promise<Response>>(problem(status));
			const client = createClient({
				fetchImpl,
				getSessionToken: () => undefined,
			});

			await expect(
				client.auth.requestPasswordReset.post({
					email: createUntypedString('a@example.test'),
				}),
			).rejects.toBeDefined();

			expect(fetchImpl).toHaveBeenCalledTimes(1);
		},
	);

	test.each([429, 503, 504])(
		'a GET answered %i is sent exactly once (TanStack Query owns read retries)',
		async (status) => {
			const fetchImpl = vi.fn<() => Promise<Response>>(problem(status));
			const client = createClient({
				fetchImpl,
				getSessionToken: () => undefined,
			});

			await expect(client.auth.userAuthData.get()).rejects.toBeDefined();

			expect(fetchImpl).toHaveBeenCalledTimes(1);
		},
	);
});
