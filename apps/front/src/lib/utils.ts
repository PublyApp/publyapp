import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// radan-ui's `rounded-input` radius and shadow names (as its own `cn` knows
// them): a caller's `rounded-*` / `shadow-*` must replace them, not sit beside.
const twMerge = extendTailwindMerge<'radan-shadow'>({
	extend: {
		classGroups: {
			rounded: [{ rounded: ['input'] }],
			'radan-shadow': [
				{ shadow: ['raised-control', 'primary-raised', 'popover'] },
			],
		},
		conflictingClassGroups: {
			'radan-shadow': ['shadow'],
			shadow: ['radan-shadow'],
		},
	},
});

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
