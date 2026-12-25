import { createContext, useContext } from 'react';
import { cn } from '~/lib/utils';

/** Density of a permission matrix, chosen once on its Root, and the look of
 * every part for each density. */
export type Density = 'card' | 'compact';

export const LOOKS = {
	root: {
		card: 'grid grid-cols-1 gap-4 lg:grid-cols-2',
		compact: 'publy-perm-matrix',
	},
	column: {
		card: 'flex min-w-0 flex-col gap-4',
		compact: 'publy-perm-matrix-col',
	},
	group: { card: 'flex min-w-0 flex-col gap-0.5', compact: '' },
	groupHeader: {
		card: 'flex items-center justify-between gap-3 rounded-[var(--publy-radius-sm)] bg-muted px-3 py-2',
		compact: 'publy-perm-group-header',
	},
	groupTitle: {
		card: 'publy-type-section-title truncate',
		compact: 'text-[13px] font-semibold',
	},
	groupCount: {
		card: 'shrink-0 text-xs tabular-nums text-muted-foreground',
		compact: 'text-[11px] text-[var(--publy-foreground-subtle)]',
	},
	list: { card: 'flex flex-col', compact: '' },
	row: {
		card: 'rounded-[var(--publy-radius-sm)] px-3 py-1.5',
		compact: 'publy-perm-row',
	},
	line: {
		card: 'flex items-center gap-2.5 text-sm',
		compact: 'flex min-w-0 flex-1 items-center gap-[11px] text-sm',
	},
	key: {
		card: 'ml-auto font-mono text-xs text-muted-foreground',
		compact: 'publy-perm-key',
	},
} as const satisfies Record<string, Record<Density, string>>;

export const DensityContext = createContext<Density>('card');

export const useLook = (part: keyof typeof LOOKS, className?: string): string =>
	cn(LOOKS[part][useContext(DensityContext)], className);
