import { useBlocker } from '@tanstack/react-router';

/**
 * Guards leaving a page that holds unsaved work, resolved by the page's own
 * confirm dialog (`withResolver`). One predicate answers both the in-app
 * navigation and the browser's « Leave site? » prompt, so an untouched form never
 * arms either: the router's default would keep the browser prompt armed for the
 * page's whole lifetime. The predicate is read live at the moment of leaving.
 */
export const useLeaveGuard = (hasUnsavedWork: () => boolean) =>
	useBlocker({
		shouldBlockFn: hasUnsavedWork,
		enableBeforeUnload: hasUnsavedWork,
		withResolver: true,
	});
