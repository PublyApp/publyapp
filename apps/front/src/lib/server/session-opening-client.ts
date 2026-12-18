import { getRequestHeader } from '@tanstack/react-start/server';

import type { ApiClient } from '@org/client-ts/apiClient';

import { createClient } from '../api-client/client-manager';

const readBrowserUserAgent = (): string | undefined => {
	try {
		return getRequestHeader('user-agent') || undefined;
	} catch {
		return undefined;
	}
};

/**
 * The one way a server function builds a client for a call that OPENS a session
 * (login, invitation acceptance): the API stores the request's User-Agent as the
 * session's device, so the browser's value is forwarded instead of this server's.
 * The value stays untrusted text; the API bounds and never interprets it.
 */
const createSessionOpeningClient = (
	getSessionToken: () => string | undefined,
): ApiClient =>
	createClient({ getSessionToken, userAgent: readBrowserUserAgent() });

export { createSessionOpeningClient };
