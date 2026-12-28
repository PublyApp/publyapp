import type { ReactNode } from 'react';
import { ErrorKindState } from '~/components/error-views/error-kind-state';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { PreviousRowsProvider } from '~/components/table/previous-rows';
import { toListQuery } from '~/components/table/to-list-query';
import { StateSurface } from '~/components/ui/state-surface';

import type { NarrowingCause } from '../list/list-narrowing';
import { NoResultState } from '../list/no-result-state';
import { HistoryFeed } from './history-feed';
import { HistorySkeleton } from './history-skeleton';
import type { HistoryEvent } from './history-types';

/**
 * The shared history's body: the loading skeleton, the error, the empty and
 * no-match surfaces, or the day-grouped feed with its retention footnote and
 * pager. Split out of `HistoryPage` so the page stays under the
 * `react-doctor/no-giant-component` size bound, and the state ladder lives in
 * `QueryDisplay` instead of an `if` chain.
 */
export const HistoryBody = ({
	testId,
	events,
	locale,
	showOrganisation,
	onOpen,
	emptyTitle,
	emptyText,
	noResultCause,
	onClearNoResult,
	searchTestId,
	footnote,
	pager,
	query,
}: {
	testId: string;
	events: readonly HistoryEvent[];
	locale: string;
	showOrganisation: boolean;
	onOpen: (event: HistoryEvent) => void;
	emptyTitle: string;
	emptyText: string;
	/** What narrows the history (null: nothing does) and how to clear it. */
	noResultCause: NarrowingCause | null;
	onClearNoResult: () => void;
	searchTestId: string;
	/** The exact whole-collection summary, or the « — » unknown variant. */
	footnote: string;
	pager?: ReactNode;
	query: QueryDisplayQuery<unknown>;
}) => {
	const emptyNode = noResultCause ? (
		<NoResultState
			cause={noResultCause}
			onClear={onClearNoResult}
			testId={`${testId}-no-match`}
			searchTestId={searchTestId}
		/>
	) : (
		<StateSurface
			title={emptyTitle}
			description={emptyText}
			testId={`${testId}-empty`}
		/>
	);
	// `QueryDisplay` reads emptiness from `data`; the API returns a page object
	// (never an empty array), so hand it the event list — the same predicate the
	// hand-written ladder used.
	const list = toListQuery(query, events.length);
	const stateQuery: QueryDisplayQuery = { ...list.query, data: events };

	return (
		<QueryDisplay
			query={stateQuery}
			LoadingSlot={<HistorySkeleton testId={testId} />}
			ErrorSlot={
				<ErrorKindState
					scale="inline"
					panel
					error={query.error}
					onRetry={() => void query.refetch()}
					testId={`${testId}-error`}
				/>
			}
			EmptySlot={emptyNode}
		>
			{() => (
				<PreviousRowsProvider value={list.isPrevious}>
					<HistoryFeed
						testId={testId}
						events={events}
						locale={locale}
						showOrganisation={showOrganisation}
						onOpen={onOpen}
					/>
					<p
						className="py-2 text-center text-xs text-muted-foreground"
						data-testid={`${testId}-count`}
					>
						{footnote}
					</p>
					{pager}
				</PreviousRowsProvider>
			)}
		</QueryDisplay>
	);
};
