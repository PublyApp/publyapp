import { screen } from '@testing-library/react';

/** The ⋯ trigger of a row, in page order: the real row menu, never a stand-in. */
export const getRowMenuTrigger = (index = 0): HTMLElement => {
	const triggers = screen
		.getAllByRole('button')
		.filter((button) => button.classList.contains('publy-row-action-trigger'));
	const trigger = triggers[index];
	if (trigger === undefined) {
		throw new Error(`No row menu trigger at ${index}`);
	}
	return trigger;
};

/** A press runs its action once the menu has closed: wait past that before saying « never ran ». */
export const letMenuClose = () =>
	new Promise<void>((resolve) => setTimeout(resolve, 60));
