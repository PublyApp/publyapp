import { forgetTabTenantId } from '~/lib/session/selected-tenant-storage';

let leaving = false;

/**
 * The one way a tab leaves for another person: a full page load of `/login`
 * (its guard opens the right surface), which drops typed text, every cached
 * read and every late answer at once. Only this tab's own organisation is
 * forgotten. The leave guards ask the browser before a page unloads; this
 * leave is not theirs to stop, so that question is silenced first.
 */
export const leaveForNewPerson = (): void => {
	if (leaving) {
		return;
	}
	leaving = true;
	forgetTabTenantId();
	window.addEventListener(
		'beforeunload',
		(event) => {
			event.stopImmediatePropagation();
		},
		{ capture: true },
	);
	window.location.replace('/login');
};
