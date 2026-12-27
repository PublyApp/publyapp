import { matchQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { currentUserApi } from '~/lib/query/auth';
import {
	readSignedInPerson,
	writeSignedInPerson,
} from '~/lib/session/signed-in-person-storage';

import { leaveForNewPerson } from './leave-for-new-person';
import {
	readCachedPersonId,
	readCurrentUser,
	setShownPerson,
	shownPerson,
} from './signed-in-person';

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
	const navigate = useNavigate();

	useEffect(() => {
		if (!onAuthedSurface) {
			setShownPerson(null);
			return;
		}
		const decide = () => {
			const answered = readCachedPersonId(queryClient);
			if (!answered) {
				return;
			}
			const before = shownPerson();
			if (before !== null && before !== answered) {
				void leaveForNewPerson(navigate);
				return;
			}
			setShownPerson(answered);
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
				shownPerson() &&
				shared &&
				shared !== shownPerson()
			) {
				readCurrentUser(queryClient).catch(() => undefined);
			}
		};
		window.addEventListener('focus', onFront);
		document.addEventListener('visibilitychange', onFront);
		return () => {
			setShownPerson(null);
			unsubscribe();
			window.removeEventListener('focus', onFront);
			document.removeEventListener('visibilitychange', onFront);
		};
	}, [onAuthedSurface, queryClient, navigate]);
};
