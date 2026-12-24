import { createUntypedString } from '@microsoft/kiota-abstractions';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { ApiClient } from '@org/client-ts/apiClient';

const mocks = vi.hoisted(() => ({
	getRequestHeader:
		vi.fn<typeof import('@tanstack/react-start/server').getRequestHeader>(),
}));

vi.mock('@tanstack/react-start/server', () => ({
	getRequestHeader: mocks.getRequestHeader,
}));

vi.mock('../env', () => ({
	getPublicEnv: () => ({ apiBaseUrl: 'https://api.example.test' }),
	getServerEnv: () => ({ apiBaseUrl: 'https://api.example.test' }),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { createSessionOpeningClient } from './session-opening-client';

const BROWSER_UA =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36';

const loginBody = (client: ApiClient) =>
	({
		email: createUntypedString('a@example.com'),
		password: createUntypedString('pw'),
	}) as Parameters<typeof client.auth.login.post>[0];

describe('createSessionOpeningClient', () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		mocks.getRequestHeader.mockReset();
	});

	test('sends the browser user agent, not the server one, on the API call', async () => {
		mocks.getRequestHeader.mockReturnValue(BROWSER_UA);
		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response('{}', { status: 200 }));

		const client = createSessionOpeningClient(() => undefined);
		await client.auth.login.post(loginBody(client)).catch(() => undefined);

		expect(mocks.getRequestHeader).toHaveBeenCalledWith('user-agent');
		const request = fetchMock.mock.calls[0]?.[0];
		const sent =
			request instanceof Request
				? request.headers
				: new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
		expect(sent.get('user-agent')).toBe(BROWSER_UA);
	});

	test('sends no forced user agent when the incoming request has none', async () => {
		mocks.getRequestHeader.mockReturnValue(undefined);
		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(new Response('{}', { status: 200 }));

		const client = createSessionOpeningClient(() => undefined);
		await client.auth.login.post(loginBody(client)).catch(() => undefined);

		const request = fetchMock.mock.calls[0]?.[0];
		const sent =
			request instanceof Request
				? request.headers
				: new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
		expect(sent.get('user-agent') ?? '').not.toContain('Chrome');
	});
});
