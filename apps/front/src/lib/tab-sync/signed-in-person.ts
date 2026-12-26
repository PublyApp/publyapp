import type { QueryClient } from '@tanstack/react-query';
import { currentUserApi, toCurrentUser } from '~/lib/query/auth';

import type { GetUserAuthDataResult } from '@org/client-ts/models/index';

import { leavingNow, leftForNewPersonRecently } from './leave-for-new-person';

export const readCachedPersonId = (queryClient: QueryClient): string | null =>
	toCurrentUser(
		queryClient.getQueryData<GetUserAuthDataResult>(currentUserApi.me.getKey()),
	)?.id ?? null;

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
 * nobody answers or it is the same person. A tab that left a moment ago asks
 * once only.
 */
export const whoIsSignedIn = async (
	queryClient: QueryClient,
): Promise<'other' | 'leaving' | 'over'> => {
	if (leavingNow()) {
		return 'leaving';
	}
	if (leftForNewPersonRecently()) {
		return 'over';
	}
	const drawnFor = shown;
	try {
		await readCurrentUser(queryClient);
	} catch {
		return 'over';
	}
	if (leavingNow()) {
		return 'leaving';
	}
	const answered = readCachedPersonId(queryClient);
	return answered !== null && answered !== drawnFor ? 'other' : 'over';
};
