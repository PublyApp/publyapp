import { Link } from '@tanstack/react-router';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { cn } from '~/lib/utils';

import type { ScheduleHandlers } from './_schedule-request';
import {
	MutedWhenSuperseded,
	ScheduledPublicationCause,
	ScheduledPublicationCustomized,
	ScheduledPublicationStatus,
	ScheduledPublicationTime,
} from './_scheduled-publication-display';
import { ScheduledRowActions } from './_scheduled-row-actions';

type Translate = (key: string) => string;

/** One scheduled publication as a phone card (the queue table's columns, in
 * one place). The post text is the link to its edit page, as in the table; the
 * failure text keeps its own action link, so the card itself opens nothing. */
export const makeQueuePhoneCard =
	(
		t: Translate,
		handlers?: ScheduleHandlers,
	): ((row: ScheduledPublicationRow) => DataTablePhoneCard) =>
	(row) => {
		const muted = row.superseded && 'opacity-60';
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
				<span className={cn(muted)}>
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
			actions: handlers ? (
				<ScheduledRowActions row={row} handlers={handlers} />
			) : undefined,
			badges: (
				<MutedWhenSuperseded superseded={row.superseded}>
					<ScheduledPublicationStatus row={row} />
				</MutedWhenSuperseded>
			),
			figures: [
				{
					label: t('posts:queue-account-label'),
					value: (
						<>
							<span className={cn('max-w-full min-w-0 break-words', muted)}>
								{row.accountDisplayHandle ?? '—'}
							</span>
							<ScheduledPublicationCustomized customized={row.customized} />
						</>
					),
				},
				{
					label: t('posts:queue-scheduled-label'),
					value: (
						<div className={cn('min-w-0', muted)}>
							<ScheduledPublicationTime row={row} />
						</div>
					),
				},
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
