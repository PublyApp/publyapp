import type { ComponentType } from 'react';

import type { ColumnDef } from './column-type';

/** A decorative 24-viewBox stroke icon (Tabler); the header sizes it. */
type ColumnIcon = ComponentType<{ className?: string }>;

/** Optional per-column display hints read from TanStack's ColumnDef meta. */
export type ColumnDisplayMeta = {
	/** Icon component drawn (14px, decorative) before the header label. */
	icon: ColumnIcon;
	/** Extra class applied to both the header and body cells (e.g. width). */
	cellClassName?: string;
	/**
	 * Fixed `<col>` width in px (e.g. 104), or `'fluid'` for the column(s)
	 * that absorb the remaining space: table-layout:fixed gives an unspecified
	 * column the leftover width, the equivalent of `1fr`. The fluid columns
	 * share at least `FLUID_COLUMN_MIN_WIDTH`; under it the table scrolls
	 * sideways. Required, so a new column has to choose.
	 */
	width: number | 'fluid';
	/**
	 * Centres cell content against the full column box instead of the
	 * padded content box (e.g. a 40px actions column with a 32px trigger,
	 * where the default 14px inline padding leaves no room to centre).
	 */
	align?: 'center';
	/**
	 * Drops the column entirely (not just visually — via TanStack column
	 * visibility, so its `<col>` and cells never render) once the viewport
	 * narrows below this px width, e.g. `768`. table-layout:fixed sizes the
	 * table from the sum of its *visible* fixed-width columns, so removing a
	 * column from that sum is what keeps the table from forcing horizontal
	 * scroll on narrow screens — a CSS-only `display:none` on a `<col>`
	 * wouldn't shrink that sum, `<col>` display is largely inert.
	 */
	hideBelow?: number;
	/**
	 * Restricts `width` to viewports at or above this px breakpoint; below
	 * it, the column drops its explicit width and flexes like an unset
	 * (`1fr`-equivalent) column instead. For an identity column that must
	 * stay pinned at its ratified desktop grid width (e.g. `200px`) but
	 * can't afford that same fixed width once the other columns it shares a
	 * row with have already dropped to their `hideBelow` floor — pinning it
	 * unconditionally would blow the mobile `rows.scrollWidth <=
	 * card.clientWidth` budget table-layout:fixed enforces.
	 */
	pinWidthAbove?: number;
	/** The width below `pinWidthAbove` instead of flexing (a narrow menu column). */
	widthBelowPin?: number;
};

declare module '@tanstack/react-table' {
	interface ColumnMeta<TFeatures, TData, TValue> extends ColumnDisplayMeta {}
}

export const columnDisplayMeta = (
	column: ColumnDef<never> | { meta?: unknown },
): ColumnDisplayMeta => (column.meta ?? {}) as ColumnDisplayMeta;

/** Resolves a column's effective `<col>` width, honoring `pinWidthAbove`. */
export const resolveColumnWidth = (
	displayMeta: Pick<
		ColumnDisplayMeta,
		'width' | 'pinWidthAbove' | 'widthBelowPin'
	>,
	matchedBreakpoints: ReadonlySet<number>,
): number | undefined => {
	if (displayMeta.width === 'fluid') {
		return undefined;
	}
	if (
		displayMeta.pinWidthAbove != null &&
		!matchedBreakpoints.has(displayMeta.pinWidthAbove)
	) {
		return displayMeta.widthBelowPin;
	}
	return displayMeta.width;
};

export const resolveAriaSortState = (
	tableSort: { id: string; desc: boolean } | undefined,
	columnId: string,
): 'ascending' | 'descending' | 'none' => {
	if (tableSort?.id !== columnId) {
		return 'none';
	}

	if (tableSort.desc) {
		return 'descending';
	}
	return 'ascending';
};

export const SELECTION_COLUMN_WIDTH = 40;

/** The floor, in px, for the space the fluid columns of a table share. */
export const FLUID_COLUMN_MIN_WIDTH = 130;

/** The table's minimum width: past it the table scrolls sideways instead of
 * squeezing its fluid columns. `widths` holds one entry per visible column
 * (`undefined` for a fluid one). */
export const tableMinWidth = (
	widths: readonly (number | undefined)[],
	hasSelection: boolean,
): number => {
	let total = hasSelection ? SELECTION_COLUMN_WIDTH : 0;
	let hasFluid = false;
	for (const width of widths) {
		if (width === undefined) {
			hasFluid = true;
		} else {
			total += width;
		}
	}
	return hasFluid ? total + FLUID_COLUMN_MIN_WIDTH : total;
};
