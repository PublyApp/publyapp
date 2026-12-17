import { beforeEach, describe, expect, test, vi } from 'vitest';

const BROWSER_UA = 'Mozilla/5.0 (iPhone) Safari/604.1';

const mocks = vi.hoisted(() => ({
	createClient:
		vi.fn<
			(options: {
				getSessionToken: () => string | undefined;
				userAgent?: string;
			}) => object
		>(),
	failingPost: vi.fn<() => Promise<never>>(),
	getRequestHeader:
		vi.fn<typeof import('@tanstack/react-start/server').getRequestHeader>(),
}));

vi.mock('../api-client/client-manager', () => ({
	createClient: mocks.createClient,
}));

vi.mock('@tanstack/react-start/server', () => ({
	getRequestHeader: mocks.getRequestHeader,
	setCookie: vi.fn<typeof import('@tanstack/react-start/server').setCookie>(),
	setResponseHeader:
		vi.fn<typeof import('@tanstack/react-start/server').setResponseHeader>(),
}));

vi.mock('@tanstack/react-start', () => ({
	createServerFn: () => {
		let validatorFn:
			| ((data: Record<string, unknown>) => Record<string, unknown>)
			| undefined;
		const chain = {
			validator: (
				fn: (data: Record<string, unknown>) => Record<string, unknown>,
			) => {
				validatorFn = fn;
				return chain;
			},
			handler:
				<TResult>(
					handlerFn: (ctx: { data: Record<string, unknown> }) => TResult,
				) =>
				(input: { data: Record<string, unknown> }): TResult =>
					handlerFn({
						data: validatorFn ? validatorFn(input.data) : input.data,
					}),
		};
		return chain;
	},
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { acceptInvitation } from './invitation-actions';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { login } from './session-actions';

// The API stores the User-Agent of the request that opens a session. These server
// functions run on the front server, so each must forward the BROWSER's value.
describe('server functions that open a session forward the browser user agent', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.getRequestHeader.mockReturnValue(BROWSER_UA);
		mocks.failingPost.mockRejectedValue(new Error('stop'));
		// The API call itself is not under test: fail it right after the client is built.
		mocks.createClient.mockReturnValue({
			auth: { login: { post: mocks.failingPost } },
			invitations: {
				byToken: () => ({
					accept: { post: mocks.failingPost },
				}),
			},
		});
	});

	const sessionOpeningCall = () => mocks.createClient.mock.calls.at(-1)?.[0];

	test('login', async () => {
		await Promise.resolve()
			.then(() =>
				login({ data: { email: 'a@example.com', password: 'secret-pw-1' } }),
			)
			.catch(() => undefined);

		expect(sessionOpeningCall()?.userAgent).toBe(BROWSER_UA);
	});

	test('acceptInvitation', async () => {
		await Promise.resolve()
			.then(() =>
				acceptInvitation({
					data: {
						token: 'tok',
						mode: 'new-user' as const,
						firstName: 'Ada',
						lastName: 'Lovelace',
						password: 'a-long-enough-password-1',
					},
				}),
			)
			.catch(() => undefined);

		expect(sessionOpeningCall()?.userAgent).toBe(BROWSER_UA);
	});
});
