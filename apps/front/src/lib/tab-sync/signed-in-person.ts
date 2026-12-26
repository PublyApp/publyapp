import type { QueryClient } from '@tanstack/react-query';
import { currentUserApi, toCurrentUser } from '~/lib/query/auth';

import type { GetUserAuthDataResult } from '@org/client-ts/models/index';

import { leavingNow, leftForNewPersonRecently } from './leave-for-new-person';

export const readCachedPersonId = (queryClient: QueryClient): string | null =>
	toCurrentUser(
		queryClient.getQueryData<GetUserAuthDataResult>(currentUserApi.me.getKey()),
	)?.id ?? null;

const ASK_LIMIT_MS = 5000;

const withinTime = <T>(work: Promise<T>, ms: number): Promise<T> =>
	new Promise<T>((resolve, reject) => {
		const timer = window.setTimeout(() => reject(new Error('timeout')), ms);
		work.then(resolve, reject).finally(() => window.clearTimeout(timer));
	});

/** The person this page was drawn for, once the server has said so. One per
 * document: the page is rebuilt from nothing when a tab leaves. */
let shown: string | null = null;
export const shownPerson = (): string | null => shown;
export const setShownPerson = (personId: string | null): void => {
	shown = personId;
};

/** Asks the server who is signed in. A failed read decides nothing. */
export const readCurrentUser = (queryClient: QueryClient) =>
	queryClient.query({
		...currentUserApi.me.getFetchOptions(),
		staleTime: 0,
		meta: { skipAuthedErrorBackstop: true },
	});

/**
 * Before a tab signs out on a refused session: 'other' when the server still
 * answers for a person other than the one this page was drawn for (a sign-in
 * made elsewhere), 'leaving' when the tab is already on its way, 'over' when
 * nobody answers (within 5 s) or it is the same person. A page that knows no
 * person and left a moment ago does not ask again.
 */
export const whoIsSignedIn = async (
	queryClient: QueryClient,
): Promise<'other' | 'leaving' | 'over'> => {
	if (leavingNow()) {
		return 'leaving';
	}
	if (shown === null && leftForNewPersonRecently()) {
		return 'over';
	}
	const drawnFor = shown;
	try {
		await withinTime(readCurrentUser(queryClient), ASK_LIMIT_MS);
	} catch {
		return 'over';
	}
	if (leavingNow()) {
		return 'leaving';
	}
	const answered = readCachedPersonId(queryClient);
	return answered !== null && answered !== drawnFor ? 'other' : 'over';
};
