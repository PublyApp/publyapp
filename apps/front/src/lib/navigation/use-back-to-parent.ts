import { useCanGoBack, useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

const withoutTrailingSlash = (pathname: string) =>
	pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

/**
 * What the back arrow of a detail page does. Coming from its parent, it goes
 * back one entry, so the list keeps its filters and its place. From anywhere
 * else (a link, a reload) it replaces the page with the parent.
 */
export const useBackToParent = (parent: string | undefined) => {
	const router = useRouter();
	const canGoBack = useCanGoBack();
	const cameFrom = useRef<string>(undefined);

	useEffect(
		() =>
			router.subscribe('onResolved', ({ fromLocation, pathChanged }) => {
				if (pathChanged && fromLocation) {
					cameFrom.current = withoutTrailingSlash(fromLocation.pathname);
				}
			}),
		[router],
	);

	return () => {
		if (parent === undefined) {
			return;
		}
		if (canGoBack && cameFrom.current === withoutTrailingSlash(parent)) {
			router.history.back();
			return;
		}
		void router.navigate({ to: parent, replace: true });
	};
};
