import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// radan-ui's `rounded-input` radius: a caller's own `rounded-*` must replace it.
const twMerge = extendTailwindMerge({
	extend: { classGroups: { rounded: [{ rounded: ['input'] }] } },
});

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
