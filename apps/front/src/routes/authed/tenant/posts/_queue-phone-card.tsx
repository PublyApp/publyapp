import { Link } from '@tanstack/react-router';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-cards';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { cn } from '~/lib/utils';

import {
	MutedWhenSuperseded,
	ScheduledPublicationCause,
	ScheduledPublicationCustomized,
	ScheduledPublicationStatus,
	ScheduledPublicationTime,
} from './_scheduled-publication-display';

type Translate = (key: string) => string;

/** One scheduled publication as a phone card (the queue table's columns, in
 * one place). The post text is the link to its edit page, as in the table; the
 * failure text keeps its own action link, so the card itself opens nothing. */
export const makeQueuePhoneCard =
	(t: Translate): ((row: ScheduledPublicationRow) => DataTablePhoneCard) =>
	(row) => {
		const text = (
			<span
				className="line-clamp-2 min-w-0"
				title={row.postBodyPreview ?? undefined}
			>
				{row.postBodyPreview ?? '—'}
			</span>
		);
		return {
			title: (
				<span className={cn(row.superseded && 'opacity-60')}>
					{row.postId ? (
						<Link
							title={t('posts:publication-open-post')}
							to="/tenant/posts/$postId/edit"
							params={{ postId: row.postId }}
							className="publy-record-link"
						>
							{text}
						</Link>
					) : (
						text
					)}
				</span>
			),
			badges: (
				<MutedWhenSuperseded superseded={row.superseded}>
					<ScheduledPublicationStatus row={row} />
				</MutedWhenSuperseded>
			),
			figures: [
				[
					t('posts:queue-account-label'),
					<MutedWhenSuperseded superseded={row.superseded}>
						{row.accountDisplayHandle ?? '—'}
						<ScheduledPublicationCustomized customized={row.customized} />
					</MutedWhenSuperseded>,
				],
				[
					t('posts:queue-scheduled-label'),
					<MutedWhenSuperseded superseded={row.superseded}>
						<ScheduledPublicationTime row={row} />
					</MutedWhenSuperseded>,
				],
			],
			extra: (
				<ScheduledPublicationCause
					status={row.status}
					cause={row.lastError}
					category={row.failureCategory}
					reason={row.failureReason}
					detail={row.failureDetail}
					postId={row.postId}
					accountLabel={row.accountDisplayHandle}
					accountProvider={row.accountProvider}
					superseded={row.superseded}
				/>
			),
		};
	};
