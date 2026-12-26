import type { QueryClient } from '@tanstack/react-query';
import { matchQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef } from 'react';
import { browserStorage } from '~/lib/browser-storage/browser-storage-instance';
import { currentUserApi, toCurrentUser } from '~/lib/query/auth';

import type { GetUserAuthDataResult } from '@org/client-ts/models/index';

/** The person last seen signed in by any tab of this browser. */
const SIGNED_IN_PERSON_KEY = 'publyapp:signed-in-person';

export const readCachedPersonId = (queryClient: QueryClient): string | null =>
	toCurrentUser(
		queryClient.getQueryData<GetUserAuthDataResult>(currentUserApi.me.getKey()),
	)?.id ?? null;

/**
 * The one rule: a tab shows its page for one person. When the person signed in
 * is another one, the tab goes through `/login` (whose guard opens the right
 * surface) with no question, and drops what was typed and every cached read.
 * The same person again changes nothing.
 *
 * The person is learned from the current-user cache, from `settle` (the caller
 * that just re-read it) and, for a tab that missed the message, from the
 * shared value when the tab comes back to the front.
 */
export const useFollowSignedInPerson = (onAuthedSurface: boolean) => {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const shownFor = useRef<string | null>(null);

	/** True when the page may stay. */
	const settle = useCallback(
		(id: string | null | undefined): boolean => {
			if (!id) {
				return true;
			}
			browserStorage.set(SIGNED_IN_PERSON_KEY, id);
			const before = shownFor.current;
			shownFor.current = id;
			if (before === null || before === id) {
				return true;
			}
			void navigate({
				to: '/login',
				replace: true,
				ignoreBlocker: true,
			}).then(() => {
				queryClient.clear();
			});
			return false;
		},
		[navigate, queryClient],
	);

	useEffect(() => {
		if (!onAuthedSurface) {
			shownFor.current = null;
			return;
		}
		const read = () => settle(readCachedPersonId(queryClient));
		// The person is learned from the cache, whoever reads or refetches it.
		void queryClient
			.query({
				...currentUserApi.me.getFetchOptions(),
				staleTime: 'static',
			})
			.then(read, () => undefined);
		read();
		return queryClient.getQueryCache().subscribe((event) => {
			if (
				event.type === 'updated' &&
				matchQuery({ queryKey: currentUserApi.me.getKey() }, event.query)
			) {
				read();
			}
		});
	}, [onAuthedSurface, queryClient, settle]);

	useEffect(() => {
		if (!onAuthedSurface) {
			return;
		}
		const check = () => {
			if (shownFor.current && document.visibilityState === 'visible') {
				settle(browserStorage.get(SIGNED_IN_PERSON_KEY));
			}
		};
		window.addEventListener('focus', check);
		document.addEventListener('visibilitychange', check);
		return () => {
			window.removeEventListener('focus', check);
			document.removeEventListener('visibilitychange', check);
		};
	}, [onAuthedSurface, settle]);

	return settle;
};
