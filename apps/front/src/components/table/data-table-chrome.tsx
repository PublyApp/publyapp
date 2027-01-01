import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ListToolbar } from '~/components/list/list-toolbar';
import { PinnedPager } from '~/components/list/pinned-chrome';
import { LoadingSpinner } from '~/components/ui/loading-spinner';
import { SearchInput } from '~/components/ui/search-input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '~/components/ui/select';
import { PAGE_SIZE_OPTIONS } from '~/lib/url-state/table-search-params';

import { derivePaginationRange } from './pagination-range';
import { usePreviousRows } from './use-previous-rows';

/**
 * Shared i18n key for the "disabled while rows are selected" tooltip title —
 * export it so route-level tables don't hand-roll their own duplicate
 * literal (see tenants/$tenantId/roles.tsx's now-removed local copy).
 */
export const SELECTION_LOCKED_TITLE_KEY = 'selection-locked-while-selecting';

/**
 * The root of a table screen: at least the page's height, so a short list
 * still fills it. The page scrolls, never the table (radan-ui's table-scroll
 * rule). `data-list-page` carries what the pinned toolbar and pager read:
 * `--search-height`, `--list-pager` and the focus margins. `children` gets the
 * toolbar's height setter to hand to `DataTableToolbar`.
 */
export type DataTablePlacement = 'page' | 'card';

export const DataTablePage = ({
	testId,
	placement = 'page',
	children,
}: {
	testId?: string;
	/** `page`: the table is the page, its chrome pins to the page edges. `card`:
	 * it sits among other content (a settings card), so nothing pins to the edge. */
	placement?: DataTablePlacement;
	children: (setToolbarHeight: (height: number) => void) => ReactNode;
}) => {
	const [toolbarHeight, setToolbarHeight] = useState(0);
	return (
		<div
			className="flex min-h-full flex-1 flex-col gap-3"
			data-testid={testId}
			data-list-page={placement === 'page' ? '' : undefined}
			data-data-table=""
			style={{ '--search-height': `${toolbarHeight}px` } as CSSProperties}
		>
			{children(setToolbarHeight)}
		</div>
	);
};

/** The pager: pinned to the page's bottom edge, or in the flow under a card's table. */
export const DataTablePager = ({
	placement,
	children,
}: {
	placement: DataTablePlacement;
	children: ReactNode;
}) => (placement === 'page' ? <PinnedPager>{children}</PinnedPager> : children);

export type DataTableToolbarProps = {
	testId: string;
	/**
	 * Both omitted together hides the search input entirely — for a list
	 * whose backend has no search contract, rendering a text box that quietly
	 * does nothing is a lie about what the product can do (users-auth-r6-F2).
	 * Every list with a real search contract must keep passing both.
	 */
	searchDraft?: string;
	onSearchDraftChange?: (value: string) => void;
	searchPlaceholder?: string;
	disabled?: boolean;
	disabledTitle?: string;
	toolbarEnd?: ReactNode;
	/** The toolbar's measured height, for the header that pins under it. */
	onHeightChange?: (height: number) => void;
};

/** The pinned search row of a table: the search input, then `toolbarEnd`.
 * It is the list page's `ListToolbar`, so a table and a list page pin, wrap
 * and publish their height the same way. */
export const DataTableToolbar = ({
	testId,
	searchDraft,
	onSearchDraftChange,
	searchPlaceholder,
	disabled = false,
	disabledTitle,
	toolbarEnd,
	onHeightChange,
}: DataTableToolbarProps) => {
	const { t } = useTranslation('common');
	const top = useRef<HTMLElement>(null);
	const resolvedPlaceholder = searchPlaceholder ?? t('search');

	return (
		<ListToolbar
			testId={testId}
			top={top}
			onHeightChange={onHeightChange}
			search={
				onSearchDraftChange ? (
					<SearchInput
						aria-label={t('search')}
						size="table"
						value={searchDraft ?? ''}
						onValueChange={onSearchDraftChange}
						disabled={disabled}
						title={disabled ? disabledTitle : undefined}
						placeholder={resolvedPlaceholder}
						clearLabel={t('clear-search')}
						data-testid={`${testId}-search`}
					/>
				) : null
			}
		>
			{toolbarEnd}
		</ListToolbar>
	);
};

export type DataTableCursorFooterProps = {
	testId: string;
	pageIndex: number;
	size: number;
	onSizeChange: (nextSize: number) => void;
	/** Rows rendered on the current page — the range counter's end bound.
	 * Distinct from `size`: the last page is usually partial (#282).
	 * REQUIRED on purpose (#1562): when it was optional it silently fell back
	 * to `size`, so a caller that forgot it showed "1–20" on a page holding 7
	 * rows. An omission is a wrong number on screen, not a missing feature —
	 * the type is what makes forgetting impossible. */
	pageRowCount: number;
	/** Total item count for the current query, when the backend exposes one.
	 * A missing value means UNKNOWN (cursor surfaces, count still in flight)
	 * and renders the bare range — never zero (#999's distinction). */
	totalCount?: number | null;
	hasPreviousPage: boolean;
	hasNextPage: boolean;
	isPaginationPending: boolean;
	onNextPage: () => void;
	onPreviousPage: () => void;
	disabled?: boolean;
	disabledTitle?: string;
};

/** "Rows per page" + Previous/Next cursor pager. Extracted so non-table list
 * surfaces can share the exact footer DataTable renders. */
export const DataTableCursorFooter = ({
	testId,
	pageIndex,
	size,
	onSizeChange,
	pageRowCount,
	totalCount,
	hasPreviousPage,
	hasNextPage,
	isPaginationPending,
	onNextPage,
	onPreviousPage,
	disabled = false,
	disabledTitle,
}: DataTableCursorFooterProps) => {
	const { t } = useTranslation('common');
	const isPrevious = usePreviousRows();
	const isBusy = isPaginationPending || isPrevious;
	const paginationDisabled = disabled || isBusy;

	// #999's rule propagated to the label: a total of zero is only ever shown
	// when zero is REAL; an absent total means unknown and shows the bare
	// range. `pageRowCount` is required (#1562), so there is no fallback to
	// `size` left to hide a partial last page behind a full-page count.
	const range = derivePaginationRange({
		pageIndex,
		size,
		pageRowCount,
		totalCount,
	});
	let rangeLabelNode: string;
	if (range.kind === 'zero') {
		rangeLabelNode = t('range-no-total', { count: 0 });
	} else if (range.kind === 'known-total') {
		rangeLabelNode = t('range-of-total', {
			count: range.total,
			start: range.start,
			end: range.end,
		});
	} else {
		// Total unknown (cursor surface or count in flight): the counted
		// range alone. Never a fabricated "of 0".
		rangeLabelNode = t('range-of-counted', {
			count: range.end - range.start + 1,
			start: range.start,
			end: range.end,
		});
	}

	return (
		<div className="publy-data-table-footer" data-testid={`${testId}-footer`}>
			<div className="flex items-center gap-2">
				{/* Announced as one sentence when the asked page is on screen.
				    Emptying it while the previous rows stay is silent. */}
				<span
					aria-live="polite"
					aria-atomic="true"
					className="flex items-center gap-2 empty:-mr-2"
				>
					{isPrevious ? null : (
						<>
							<span data-slot="page-label" data-testid={`${testId}-page-label`}>
								{t('page-n', { page: pageIndex + 1 })}
							</span>
							<span
								data-slot="range-label"
								data-testid={`${testId}-range-label`}
							>
								{rangeLabelNode}
							</span>
						</>
					)}
				</span>
				{isPrevious ? (
					<span data-slot="page-label">
						{t('loading-page-n', { page: pageIndex + 1 })}
					</span>
				) : null}
				{isBusy ? (
					<span aria-hidden="true" className="flex">
						<LoadingSpinner className="size-3.5" />
					</span>
				) : null}
			</div>

			<div className="flex items-center gap-4">
				<div className="flex items-center gap-2">
					<span data-slot="rows-per-page-label">{t('rows-per-page')}</span>
					<span
						className="publy-page-size-select"
						data-testid={`${testId}-page-size`}
					>
						<Select
							value={String(size)}
							onValueChange={(nextValue) => {
								if (typeof nextValue === 'string') {
									onSizeChange(Number(nextValue));
								}
							}}
							disabled={paginationDisabled}
						>
							<SelectTrigger
								aria-label={t('rows-per-page')}
								className="h-7 gap-1 rounded-[10px] bg-background px-2 text-xs shadow-none"
								data-testid={`${testId}-page-size-trigger`}
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{PAGE_SIZE_OPTIONS.map((option) => (
									<SelectItem key={String(option)} value={String(option)}>
										{option}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</span>
				</div>

				<div className="flex items-center gap-1">
					<span title={disabled ? disabledTitle : undefined}>
						<button
							className="publy-pager-button"
							type="button"
							aria-label={t('previous-page')}
							disabled={paginationDisabled || !hasPreviousPage}
							onClick={onPreviousPage}
							data-testid={`${testId}-prev-page`}
						>
							<IconChevronLeft className="size-4" />
						</button>
					</span>
					<span className="publy-pager-current">{pageIndex + 1}</span>
					<span title={disabled ? disabledTitle : undefined}>
						<button
							className="publy-pager-button"
							type="button"
							aria-label={t('next-page')}
							disabled={paginationDisabled || !hasNextPage}
							onClick={onNextPage}
							data-testid={`${testId}-next-page`}
						>
							<IconChevronRight className="size-4" />
						</button>
					</span>
				</div>
			</div>
		</div>
	);
};
