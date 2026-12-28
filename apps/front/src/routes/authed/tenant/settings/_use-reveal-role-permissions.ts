import { useCallback, useEffect, useRef } from 'react';

/** After a tap on a role card below 48rem, scrolls the permissions (under the
 * whole list) into view and focuses their heading. A `?role=` link and the
 * desktop stay where they are. */
export const useRevealRolePermissions = (
	selectedRoleId: string | undefined,
) => {
	const tapped = useRef<string | null>(null);
	useEffect(() => {
		if (tapped.current === null || tapped.current !== selectedRoleId) {
			return;
		}
		tapped.current = null;
		const card = document.querySelector(
			'[data-testid="tenant-settings-role-permissions"]',
		);
		const heading = card?.querySelector<HTMLElement>('h2');
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		card?.scrollIntoView({
			behavior: calm ? 'auto' : 'smooth',
			block: 'start',
		});
		heading?.setAttribute('tabindex', '-1');
		heading?.focus({ preventScroll: true });
	}, [selectedRoleId]);
	return useCallback((roleId: string) => {
		tapped.current = window.matchMedia('(min-width: 48rem)').matches
			? null
			: roleId;
	}, []);
};
