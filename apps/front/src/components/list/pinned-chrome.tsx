import type { ReactNode } from 'react';

/**
 * What pins a list page's toolbar and pager. Offsets: `--pinned-top` (set by the
 * main area) and the space `--list-pager` leaves under the totals.
 */
/** The root of a page that pins a toolbar and a pager: its gap is `--list-gap`,
 * the same value the pager pulls itself up by, so the last row is never cut. */
export const LIST_PAGE_ROOT_CLASS =
	'flex min-h-full flex-1 flex-col gap-(--list-gap)';

export const PINNED_TOOLBAR_CLASS =
	'flex scroll-mt-32 flex-wrap items-center justify-between gap-3 bg-background shadow-[0_-8px_0_var(--background)] transition-transform duration-200 ease-out max-md:sticky max-md:z-(--publy-z-raised) max-md:-mx-4 max-md:px-4 max-md:py-2 md:sticky md:z-(--publy-z-raised) md:-my-2 md:py-2 top-(--pinned-top) print:static';

const PINNED_PAGER_CLASS =
	'max-md:empty:hidden md:-mt-(--list-gap) md:sticky md:bottom-0 md:z-(--publy-z-raised) md:bg-background md:pb-4 print:static';

/** The pinned pager: the box that carries the class and the attribute, around a 48 px footer. */
export const PinnedPager = ({ children }: { children?: ReactNode }) => (
	<div data-list-pager="" className={PINNED_PAGER_CLASS}>
		{children}
	</div>
);
