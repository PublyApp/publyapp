import type { QueryClient } from '@tanstack/react-query';
import { matchQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { currentUserApi, toCurrentUser } from '~/lib/query/auth';
import {
	readSignedInPerson,
	writeSignedInPerson,
} from '~/lib/session/signed-in-person-storage';

import type { GetUserAuthDataResult } from '@org/client-ts/models/index';

import { leaveForNewPerson } from './leave-for-new-person';

export const readCachedPersonId = (queryClient: QueryClient): string | null =>
	toCurrentUser(
		queryClient.getQueryData<GetUserAuthDataResult>(currentUserApi.me.getKey()),
	)?.id ?? null;

/** Asks the server who is signed in. A failed read decides nothing, and must
 * not sign anyone out. */
export const readCurrentUser = (queryClient: QueryClient) =>
	queryClient.query({
		...currentUserApi.me.getFetchOptions(),
		staleTime: 0,
		meta: { skipAuthedErrorBackstop: true },
	});

/**
 * The one rule: a tab shows its page for one person, and only an answer of
 * the server says who that is. An answer naming another person sends the tab
 * to `leaveForNewPerson`; the same person changes nothing.
 *
 * A tab that missed the sign-in message learns on return to the front: when
 * the value shared by the tabs differs from its own person, it asks the server
 * again (no request otherwise) and the answer decides.
 */
export const useFollowSignedInPerson = (onAuthedSurface: boolean) => {
	const queryClient = useQueryClient();
	const shownFor = useRef<string | null>(null);

	useEffect(() => {
		if (!onAuthedSurface) {
			shownFor.current = null;
			return;
		}
		const decide = () => {
			const answered = readCachedPersonId(queryClient);
			if (!answered) {
				return;
			}
			const before = shownFor.current;
			if (before !== null && before !== answered) {
				leaveForNewPerson();
				return;
			}
			shownFor.current = answered;
			writeSignedInPerson(answered);
		};
		decide();
		const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
			if (
				event.type === 'updated' &&
				event.action.type === 'success' &&
				matchQuery({ queryKey: currentUserApi.me.getKey() }, event.query)
			) {
				decide();
			}
		});
		const onFront = () => {
			const shared = readSignedInPerson();
			if (
				document.visibilityState === 'visible' &&
				shownFor.current &&
				shared &&
				shared !== shownFor.current
			) {
				readCurrentUser(queryClient).catch(() => undefined);
			}
		};
		window.addEventListener('focus', onFront);
		document.addEventListener('visibilitychange', onFront);
		return () => {
			unsubscribe();
			window.removeEventListener('focus', onFront);
			document.removeEventListener('visibilitychange', onFront);
		};
	}, [onAuthedSurface, queryClient]);
};
