import {
	createUntypedBoolean,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import { createServerFn } from '@tanstack/react-start';
import { setCookie } from '@tanstack/react-start/server';
import { z } from 'zod';

import type { AcceptInvitationBody } from '@org/client-ts/models/index';
import { PASSWORD_MIN_LENGTH } from '@org/shared-ts/lib/auth-password-policy';
import { SESSION_TOKEN_COOKIE_KEY } from '@org/shared-ts/lib/constants';
import { selectToken } from '@org/shared-ts/lib/session/parse';
import {
	FIRST_NAME_MAX_LENGTH,
	LAST_NAME_MAX_LENGTH,
} from '@org/shared-ts/lib/user-identity-limits';

import { createClient } from '../api-client/client-manager';
import { invitationByToken } from '../api-client/invitation-by-token';
import { parseServerInput } from './parse-server-input';
import { classifyPrecheckFailure } from './precheck-outcome';
import { throwServerFailure } from './server-failure';
import {
	buildTenantSessionCookie,
	getCookieOptions,
	readSessionTokensFromCookie,
} from './session-cookie-utils';
import { createSessionOpeningClient } from './session-opening-client';

type CheckInvitationInput = {
	id: string;
	token: string;
};

const CheckInvitationInputSchema = z.object({
	id: z.string().min(1),
	token: z.string().min(1),
});

type InvitationInfoResult =
	| {
			ok: true;
			email: string;
			roleName: string;
			userExists: boolean;
	  }
	| { ok: false; reason: 'invalid' | 'unavailable' };

/**
 * Combines the pre-validation check (email/userExists) and the display
 * details (roleName) into one round trip for the accept-invitation
 * loader — calls both endpoints and
 * collapses any failure (either call, or a missing email) to a single
 * invalid-link state.
 */
export const loadInvitationInfo = createServerFn({ method: 'POST' })
	.validator((data): CheckInvitationInput =>
		parseServerInput(CheckInvitationInputSchema, data),
	)
	.handler(async ({ data }): Promise<InvitationInfoResult> => {
		const client = createClient({ getSessionToken: () => undefined });

		// Each request starts inside its own async function: a synchronous throw while
		// building one becomes a rejection that Promise.all already handles, instead of
		// leaving the other, already started request unhandled (which stops Node).
		const loadCheck = async () =>
			client.invitations.check.get({
				queryParameters: { id: data.id, token: data.token },
			});
		const loadDetails = async () =>
			invitationByToken(client, data.token).details.get();

		try {
			const [checkResult, detailsResult] = await Promise.all([
				loadCheck(),
				loadDetails(),
			]);

			if (!detailsResult?.email) {
				return { ok: false, reason: 'invalid' };
			}

			return {
				ok: true,
				email: detailsResult.email,
				roleName: detailsResult.roleName ?? '',
				userExists: checkResult?.userExists ?? false,
			};
		} catch (error) {
			return { ok: false, reason: classifyPrecheckFailure(error) };
		}
	});

type AcceptInvitationInput =
	| {
			token: string;
			mode: 'new-user';
			firstName: string;
			lastName: string;
			password: string;
	  }
	| {
			token: string;
			mode: 'existing-account';
	  };

const AcceptInvitationInputSchema = z.discriminatedUnion('mode', [
	z.object({
		token: z.string().min(1),
		mode: z.literal('new-user'),
		firstName: z.string().min(1).max(FIRST_NAME_MAX_LENGTH),
		lastName: z.string().min(1).max(LAST_NAME_MAX_LENGTH),
		password: z.string().min(PASSWORD_MIN_LENGTH).max(255),
	}),
	z.object({
		token: z.string().min(1),
		mode: z.literal('existing-account'),
	}),
]);

type AcceptInvitationResult = {
	sessionExpiresAt?: string;
	tenantId?: string;
	userId?: string;
};

/**
 * Accepts an invitation for either a brand-new account or the caller's
 * already-signed-in account, then establishes the session the same way
 * login does (setCookie here, never in the browser — see session-actions.ts).
 *
 * For useExistingAccount=true the API identifies the acting user from the
 * X-Session-Token header (not the request body), so that mode reads the
 * session token out of the incoming cookie and requires one to be present.
 */
export const acceptInvitation = createServerFn({ method: 'POST' })
	.validator((data): AcceptInvitationInput =>
		parseServerInput(AcceptInvitationInputSchema, data),
	)
	.handler(async ({ data }): Promise<AcceptInvitationResult> => {
		let sessionTokenHeader: string | undefined;

		if (data.mode === 'existing-account') {
			const { staffToken, tenantToken } = readSessionTokensFromCookie();
			sessionTokenHeader =
				selectToken({ staffToken, tenantToken }, 'tenant') ||
				selectToken({ staffToken, tenantToken }, 'staff');

			if (!sessionTokenHeader) {
				throw {
					responseStatusCode: 401,
					status: 401,
					title: 'Unauthorized',
					detail: 'missing session token',
				};
			}
		}

		const client = createSessionOpeningClient(() => sessionTokenHeader);
		const body = {
			firstName: createUntypedString(
				data.mode === 'new-user' ? data.firstName : '',
			),
			lastName: createUntypedString(
				data.mode === 'new-user' ? data.lastName : '',
			),
			password: createUntypedString(
				data.mode === 'new-user' ? data.password : '',
			),
			useExistingAccount: createUntypedBoolean(
				data.mode === 'existing-account',
			),
		} as AcceptInvitationBody;

		let result;
		try {
			result = await invitationByToken(client, data.token).accept.post(body);
		} catch (error) {
			throwServerFailure(error, 'failed to accept invitation');
		}

		if (!result?.sessionToken) {
			throw {
				responseStatusCode: 401,
				status: 401,
				title: 'Unauthorized',
				detail: 'missing session token',
			};
		}

		const sessionExpiresAt = result.sessionExpiresAt
			? new Date(result.sessionExpiresAt).toISOString()
			: undefined;

		setCookie(
			SESSION_TOKEN_COOKIE_KEY,
			buildTenantSessionCookie(result.sessionToken),
			getCookieOptions(sessionExpiresAt),
		);

		return {
			sessionExpiresAt,
			tenantId: result.tenantId ?? undefined,
			userId: result.userId ?? undefined,
		};
	});
