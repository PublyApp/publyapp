import { useCallback, useEffect, useRef } from 'react';

/** Brings the role's permissions into view and focuses their heading; scrolls
 * once more when the card changes size (the role has loaded), unless the person
 * has scrolled meanwhile. */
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
	const height = card.offsetHeight;
	const moves = new AbortController();
	for (const type of ['wheel', 'touchmove', 'keydown']) {
		window.addEventListener(type, () => moves.abort(), {
			signal: moves.signal,
		});
	}
	const resize = new ResizeObserver(() => {
		if (card.offsetHeight !== height) {
			resize.disconnect();
			if (!moves.signal.aborted) {
				scroll();
			}
		}
	});
	resize.observe(card);
	setTimeout(() => {
		resize.disconnect();
		moves.abort();
	}, 4000);
};

/** A tap on a role card below 48rem brings the permissions into view, also when
 * that role is already open. Back and forward, a `?role=` link and the desktop
 * never move the page or the focus. */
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
