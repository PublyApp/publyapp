import type { ReactNode } from 'react';

/**
 * What pins a list page's toolbar and pager, in one place: the toolbar's class, and the pager's wrapper with the `data-list-pager` attribute the page padding, focus margin and selection rules read. The offsets are
 * `--pinned-top` (set by the main area from its real padding) and the space
 * `--list-pager` leaves under the totals.
 */
export const PINNED_TOOLBAR_CLASS =
	'flex scroll-mt-32 flex-wrap items-center justify-between gap-3 bg-background shadow-[0_-8px_0_var(--background)] transition-transform duration-200 ease-out max-md:sticky max-md:z-(--publy-z-raised) max-md:-mx-4 max-md:px-4 max-md:py-2 md:sticky md:z-(--publy-z-raised) md:-my-2 md:py-2 top-(--pinned-top) print:static';

const PINNED_PAGER_CLASS =
	'max-md:empty:hidden md:-mt-6 md:sticky md:bottom-0 md:z-(--publy-z-raised) md:bg-background md:pb-4 print:static';

/** The pinned pager: the box that carries the class and the attribute, around a 48 px footer. */
export const PinnedPager = ({ children }: { children?: ReactNode }) => (
	<div data-list-pager="" className={PINNED_PAGER_CLASS}>
		{children}
	</div>
);
