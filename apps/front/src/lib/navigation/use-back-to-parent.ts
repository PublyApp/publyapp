import { useRouter, useRouterState } from '@tanstack/react-router';
import { useEffect } from 'react';
import { tabBrowserStorage } from '~/lib/browser-storage/browser-storage-instance';

const VISITED_KEY = 'publyapp:visited-paths';

const withoutTrailingSlash = (pathname: string) =>
	pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

/** The pathname of each history entry of this tab, by the router's entry
 * index. Kept per tab so a reload does not forget it. */
const readVisited = (): string[] => {
	try {
		return JSON.parse(tabBrowserStorage.get(VISITED_KEY) ?? '[]') as string[];
	} catch {
		return [];
	}
};

/** Forgets this tab's pages: the next person to sign in starts afresh. */
export const forgetVisitedPaths = (): void => {
	tabBrowserStorage.remove(VISITED_KEY);
};

/** Records the page on screen under its history entry, whatever the way it
 * got there (a push or a replace with the same path included), and drops the
 * slots after it, which belong to entries that no longer follow. Mount it once,
 * where every route is seen. */
export const useTrackVisitedPaths = (pathname: string) => {
	const index = useRouterState({
		select: (state) => state.location.state.__TSR_index,
	});
	useEffect(() => {
		const visited = readVisited().slice(0, index);
		visited[index] = withoutTrailingSlash(pathname);
		tabBrowserStorage.set(VISITED_KEY, JSON.stringify(visited));
	}, [index, pathname]);
};

/**
 * What the back arrow of a detail page does. If an earlier history entry is its
 * parent, it goes back to the nearest one, so the list keeps its filters and
 * its place however many tabs and forms were opened since. Otherwise (a link
 * from elsewhere, a deep address) it replaces the page with the parent.
 */
export const useBackToParent = (parent: string | undefined) => {
	const router = useRouter();

	return () => {
		if (parent === undefined) {
			return;
		}
		const here = router.history.location.state.__TSR_index;
		const at = readVisited()
			.slice(0, here)
			.lastIndexOf(withoutTrailingSlash(parent));
		if (at >= 0) {
			router.history.go(at - here);
			return;
		}
		void router.navigate({ to: parent, replace: true });
	};
};
