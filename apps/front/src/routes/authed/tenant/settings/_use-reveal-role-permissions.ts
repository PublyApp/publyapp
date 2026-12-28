import { useCallback, useEffect, useRef } from 'react';

/** After a tap on a role card below 48rem, the permissions open under the whole
 * list, off screen: bring them into view and move focus to their heading, so a
 * screen reader reads which role opened. Desktop and a link with `?role=` stay
 * where they are. */
export const useRevealRolePermissions = (
	selectedRoleId: string | undefined,
) => {
	const tapped = useRef<string | null>(null);
	useEffect(() => {
		if (tapped.current === null || tapped.current !== selectedRoleId) {
			return;
		}
		tapped.current = null;
		const card = document.querySelector<HTMLElement>(
			'[data-testid="tenant-settings-role-permissions"]',
		);
		const heading = card?.querySelector<HTMLElement>('h2');
		if (card === null || heading === null || heading === undefined) {
			return;
		}
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		card.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
		heading.tabIndex = -1;
		heading.focus({ preventScroll: true });
	}, [selectedRoleId]);
	return useCallback((roleId: string) => {
		if (!window.matchMedia('(min-width: 48rem)').matches) {
			tapped.current = roleId;
		}
	}, []);
};
