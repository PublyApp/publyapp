import { useEffect, type ReactNode, type RefObject } from 'react';
import { cn } from '~/lib/utils';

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
	useEffect(() => {
		const row = top.current;
		if (!row) {
			return;
		}

		// Also on <html>, so a focused row can scroll clear of this pinned row.
		const publish = () => {
			onHeightChange?.(row.offsetHeight);
			document.documentElement.style.setProperty(
				'--toolbar-height',
				`${row.offsetHeight}px`,
			);
		};
		publish();
		const clear = () =>
			document.documentElement.style.removeProperty('--toolbar-height');
		if (typeof ResizeObserver === 'undefined') {
			return clear;
		}

		const observer = new ResizeObserver(publish);
		observer.observe(row);
		return () => {
			observer.disconnect();
			clear();
		};
	}, [top, onHeightChange]);

	return (
		<section
			ref={top}
			data-testid={testId ? `${testId}-toolbar` : undefined}
			data-list-toolbar=""
			data-tabs={tabs || undefined}
			className={cn(
				'flex scroll-mt-32 flex-wrap items-center justify-between gap-3 bg-background shadow-[0_-8px_0_var(--background)] transition-transform duration-200 ease-out max-md:sticky max-md:z-(--publy-z-raised) max-md:-mx-4 max-md:px-4 max-md:py-2 md:sticky md:z-(--publy-z-raised) md:-my-2 md:py-2',
				'top-(--pinned-top)',
			)}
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
