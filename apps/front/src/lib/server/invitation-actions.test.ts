import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	checkGet:
		vi.fn<
			(config: {
				queryParameters: { id: string; token: string };
			}) => Promise<{ userExists: boolean } | undefined>
		>(),
	detailsGet:
		vi.fn<
			() => Promise<{ email: string | null; roleName?: string } | undefined>
		>(),
	acceptPost: vi.fn<() => Promise<{ sessionToken?: string } | undefined>>(),
}));

vi.mock('../api-client/client-manager', () => ({
	createClient: () => ({
		invitations: {
			check: { get: mocks.checkGet },
			byInvitationId: () => ({
				details: { get: mocks.detailsGet },
				accept: { post: mocks.acceptPost },
			}),
		},
	}),
}));

/**
 * Same server-fn stub as auth-actions.test.ts: `createServerFn`'s real
 * implementation needs a server-runtime AsyncLocalStorage context that does
 * not exist when invoked directly in a unit test. Object payloads speak
 * `Record<string, unknown>` end to end, so the validated shape flows into
 * the handler context WITHOUT an escape-hatch cast (#1337).
 */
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

import {
	FIRST_NAME_MAX_LENGTH,
	LAST_NAME_MAX_LENGTH,
} from '@org/shared-ts/lib/user-identity-limits';

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { acceptInvitation, loadInvitationInfo } from './invitation-actions';

// users-auth-r6-F1: a transient failure (network/5xx) checking the
// invitation must NOT collapse into the same "invalid link" bucket as a
// terminal 4xx or a structurally-incomplete details response — it needs
// `reason: 'unavailable'` so the caller can offer a retry.
describe('loadInvitationInfo', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	test('resolves ok:true when both calls succeed and details has an email', async () => {
		mocks.checkGet.mockResolvedValue({ userExists: true });
		mocks.detailsGet.mockResolvedValue({
			email: 'rui@latticecloud.com',
			roleName: 'Approvers',
		});

		await expect(
			loadInvitationInfo({ data: { id: 'user-1', token: 'tok' } }),
		).resolves.toEqual({
			ok: true,
			email: 'rui@latticecloud.com',
			roleName: 'Approvers',
			userExists: true,
		});
	});

	test('classifies a structurally-missing email (no exception) as invalid', async () => {
		mocks.checkGet.mockResolvedValue({ userExists: false });
		mocks.detailsGet.mockResolvedValue({ email: null });

		await expect(
			loadInvitationInfo({ data: { id: 'user-1', token: 'tok' } }),
		).resolves.toEqual({ ok: false, reason: 'invalid' });
	});

	test('classifies a terminal 400 (malformed/expired/revoked token) as invalid', async () => {
		mocks.checkGet.mockResolvedValue({ userExists: false });
		mocks.detailsGet.mockRejectedValue({
			responseStatusCode: 400,
			title: 'Bad request',
		});

		await expect(
			loadInvitationInfo({ data: { id: 'user-1', token: 'tok' } }),
		).resolves.toEqual({ ok: false, reason: 'invalid' });
	});

	test('a synchronous throw while starting one request leaves no unhandled rejection', async () => {
		const unhandled: unknown[] = [];
		const record = (reason: unknown) => unhandled.push(reason);
		process.on('unhandledRejection', record);
		try {
			mocks.checkGet.mockRejectedValue(new Error('check failed later'));
			mocks.detailsGet.mockImplementation(() => {
				throw new Error('details builder threw synchronously');
			});

			await expect(
				loadInvitationInfo({ data: { id: 'user-1', token: 'bad' } }),
			).resolves.toMatchObject({ ok: false });
			await new Promise((resolve) => setTimeout(resolve, 0));

			expect(unhandled).toEqual([]);
		} finally {
			process.off('unhandledRejection', record);
		}
	});

	test('classifies a transient 500 as unavailable, not invalid', async () => {
		mocks.checkGet.mockResolvedValue({ userExists: false });
		mocks.detailsGet.mockRejectedValue({
			responseStatusCode: 500,
			title: 'Internal error',
		});

		await expect(
			loadInvitationInfo({ data: { id: 'user-1', token: 'tok' } }),
		).resolves.toEqual({ ok: false, reason: 'unavailable' });
	});

	test('classifies a network failure as unavailable, not invalid', async () => {
		mocks.checkGet.mockRejectedValue(new TypeError('Failed to fetch'));
		mocks.detailsGet.mockResolvedValue({ email: 'rui@latticecloud.com' });

		await expect(
			loadInvitationInfo({ data: { id: 'user-1', token: 'tok' } }),
		).resolves.toEqual({ ok: false, reason: 'unavailable' });
	});
});

describe('acceptInvitation name bounds', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.acceptPost.mockResolvedValue(undefined);
	});

	const newUser = (firstName: string, lastName: string) => ({
		data: {
			token: 'tok',
			mode: 'new-user' as const,
			firstName,
			lastName,
			password: 'a-long-enough-password-1',
		},
	});

	test.each([
		['firstName', FIRST_NAME_MAX_LENGTH],
		['lastName', LAST_NAME_MAX_LENGTH],
	] as const)(
		'rejects a %s over the shared limit before calling the API',
		async (field, limit) => {
			const tooLong = 'a'.repeat(limit + 1);
			const input =
				field === 'firstName' ? newUser(tooLong, 'Ok') : newUser('Ok', tooLong);

			await expect(
				Promise.resolve().then(() => acceptInvitation(input)),
			).rejects.toBeDefined();
			expect(mocks.acceptPost).not.toHaveBeenCalled();
		},
	);

	test.each([
		['firstName', FIRST_NAME_MAX_LENGTH],
		['lastName', LAST_NAME_MAX_LENGTH],
	] as const)(
		'lets a %s of exactly the shared limit through to the API',
		async (field, limit) => {
			const atLimit = 'a'.repeat(limit);
			const input =
				field === 'firstName' ? newUser(atLimit, 'Ok') : newUser('Ok', atLimit);

			await Promise.resolve()
				.then(() => acceptInvitation(input))
				.catch(() => undefined);

			expect(mocks.acceptPost).toHaveBeenCalledTimes(1);
		},
	);
});
