import { type ReactNode, type RefObject } from 'react';
import { cn } from '~/lib/utils';

import { PINNED_TOOLBAR_CLASS } from './pinned-chrome';
import { usePublishedHeight } from './use-published-height';

/**
 * A list page's pinned search row (Shopkart OS `list-toolbar.tsx`): the
 * search field, then the toolbar buttons. It wraps by itself; from `md` it
 * stays pinned at the top of the page (its background reaching up into the
 * page padding), on a phone it pins under the topbar. It publishes its own
 * height as `--search-height` so the table header can pin under it — the
 * offset is `--pinned-top` (set on the main area from the real page padding, or the phone bar height), not a hard-coded 32px
 * (#2274 §2.10).
 */
export const ListToolbar = ({
	testId,
	top,
	tabs = false,
	search,
	children,
	onHeightChange,
}: {
	testId?: string;
	top: RefObject<HTMLElement | null>;
	/** Whether the tabs stand above it (it then takes their place in the scroll). */
	tabs?: boolean;
	search: ReactNode;
	children: ReactNode;
	/** The measured height, so the page can pin the table header under it. */
	onHeightChange?: (height: number) => void;
}) => {
	usePublishedHeight(top, onHeightChange);

	return (
		<section
			ref={top}
			data-testid={testId ? `${testId}-toolbar` : undefined}
			data-list-toolbar=""
			data-tabs={tabs || undefined}
			className={cn(PINNED_TOOLBAR_CLASS)}
		>
			{search}
			<div
				data-scroll-restoration-id="list-tools"
				className="no-scrollbar -m-1 flex max-w-full min-w-0 items-center gap-2 overflow-x-auto p-1 whitespace-nowrap max-md:-mx-4 max-md:max-w-[calc(100%+2rem)] max-md:px-4 @min-[380px]:flex-wrap @min-[380px]:overflow-x-visible"
			>
				{children}
			</div>
		</section>
	);
};
