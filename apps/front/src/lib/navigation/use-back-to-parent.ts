import { useCanGoBack, useRouter } from '@tanstack/react-router';
import { useState } from 'react';

const withoutTrailingSlash = (pathname: string) =>
	pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

/** The page the user was on before this one; `undefined` on a first page.
 * Adjusts state while rendering, on the pathname the shell is given. */
export const usePreviousPathname = (pathname: string): string | undefined => {
	const [seen, setSeen] = useState<{ current: string; previous?: string }>({
		current: pathname,
	});
	if (seen.current !== pathname) {
		setSeen({ current: pathname, previous: seen.current });
	}

	return seen.current === pathname ? seen.previous : seen.current;
};

/**
 * What the back arrow of a detail page does. Coming from its parent, it goes
 * back one entry, so the list keeps its filters and its place. From anywhere
 * else (a link, a reload) it replaces the page with the parent.
 */
export const useBackToParent = (
	parent: string | undefined,
	previous: string | undefined,
) => {
	const router = useRouter();
	const canGoBack = useCanGoBack();

	return () => {
		if (parent === undefined) {
			return;
		}
		const fromParent =
			previous !== undefined &&
			withoutTrailingSlash(previous) === withoutTrailingSlash(parent);
		if (canGoBack && fromParent) {
			router.history.back();
			return;
		}
		void router.navigate({ to: parent, replace: true });
	};
};
