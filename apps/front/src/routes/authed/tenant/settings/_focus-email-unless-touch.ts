/** The e-mail field takes the focus, except on a touch screen where the keyboard would cover the form. */
export const focusEmailUnlessTouch = () =>
	window.matchMedia('(pointer: coarse)').matches ||
	document.querySelector<HTMLElement>(
		'[data-testid="invite-member-drawer"] input[type="email"]',
	);
