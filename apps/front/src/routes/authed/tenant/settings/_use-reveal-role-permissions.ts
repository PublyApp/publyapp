import { useCallback, useEffect, useRef } from 'react';

/** Scrolls the role's permissions into view and focuses their heading; once
 * more when the card first changes size (the role has loaded), unless the
 * person has scrolled since. */
const reveal = () => {
	const card = document.querySelector<HTMLElement>(
		'[data-testid="tenant-settings-role-permissions"]',
	);
	const heading = card?.querySelector<HTMLElement>('h2');
	if (!card || !heading) {
		return;
	}
	const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const scroll = () =>
		card.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
	scroll();
	heading.tabIndex = -1;
	heading.focus({ preventScroll: true });
	let moved = false;
	const stop = () => (moved = true);
	window.addEventListener('wheel', stop, { once: true });
	window.addEventListener('touchmove', stop, { once: true });
	const height = card.offsetHeight;
	const loaded = new ResizeObserver(() => {
		if (card.offsetHeight !== height) {
			loaded.disconnect();
			if (!moved) {
				scroll();
			}
		}
	});
	loaded.observe(card);
};

/** A tap on a role card below 48rem reveals the permissions, also when that
 * role is already open. Back, forward, a `?role=` link and the desktop never
 * move the page or the focus. */
export const useRevealRolePermissions = (
	selectedRoleId: string | undefined,
) => {
	const tapped = useRef<string | null>(null);
	useEffect(() => {
		const wanted = tapped.current === selectedRoleId;
		tapped.current = null;
		if (wanted) {
			reveal();
		}
	}, [selectedRoleId]);
	return useCallback(
		(roleId: string) => {
			if (window.matchMedia('(min-width: 48rem)').matches) {
				return;
			}
			if (roleId === selectedRoleId) {
				reveal();
			} else {
				tapped.current = roleId;
			}
		},
		[selectedRoleId],
	);
};
