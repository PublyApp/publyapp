import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { formatCalendarDay } from '~/utils/format-time';

import {
	MutedWhenSuperseded,
	ScheduledPublicationCause,
	ScheduledPublicationCustomized,
	ScheduledPublicationStatus,
	ScheduledPublicationTime,
} from './_scheduled-publication-display';
import { groupScheduledPublicationsByViewerDate } from './_scheduled-publication-helpers';
import { ScheduledRowActions } from './_scheduled-row-actions';

const ScheduledPublicationIdentity = ({
	row,
}: {
	row: ScheduledPublicationRow;
}) => {
	const { t } = useTranslation('posts');

	const body = (
		<div className="min-w-0">
			<p className="truncate font-medium">{row.postBodyPreview ?? '—'}</p>
			<div className="flex min-w-0 items-center gap-1.5">
				<p className="truncate text-xs text-muted-foreground">
					{row.accountDisplayHandle ?? '—'}
				</p>
				<ScheduledPublicationCustomized customized={row.customized} />
			</div>
		</div>
	);

	if (row.postId) {
		return (
			<Link
				title={t('posts:publication-open-post')}
				to="/tenant/posts/$postId/edit"
				params={{ postId: row.postId }}
				className="publy-record-link flex min-w-0 no-underline"
			>
				{body}
			</Link>
		);
	}

	return body;
};

/** `onCancel` is given only to who may cancel a schedule: no menu without it. */
export const ScheduledPublicationAgenda = ({
	rows,
	onCancel,
}: {
	rows: ScheduledPublicationRow[];
	onCancel?: (row: ScheduledPublicationRow) => void;
}) => {
	const { i18n } = useTranslation('posts');
	const language = i18n.resolvedLanguage ?? i18n.language;
	const groups = groupScheduledPublicationsByViewerDate(rows);

	return (
		<div className="space-y-4" data-touch-targets="">
			{groups.map((group) => (
				<Card
					key={group.date}
					size="sm"
					data-testid={`tenant-posts-calendar-day-${group.date}`}
				>
					<CardHeader>
						<CardTitle>
							<time dateTime={group.date}>
								{formatCalendarDay(group.date, language)}
							</time>
						</CardTitle>
					</CardHeader>
					<CardContent className="divide-y divide-border">
						{group.rows.map((row) => {
							return (
								<article key={row.id} className="py-3 first:pt-0 last:pb-0">
									<MutedWhenSuperseded superseded={row.superseded}>
										<div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-center">
											<ScheduledPublicationIdentity row={row} />
											<div className="col-start-2 row-start-1 sm:col-auto sm:row-auto">
												<ScheduledPublicationStatus row={row} />
											</div>
											<div className="col-span-3 row-start-2 sm:col-auto sm:row-auto">
												<ScheduledPublicationTime row={row} />
											</div>
											{onCancel ? (
												<div className="col-start-3 row-start-1 sm:col-auto sm:row-auto">
													<ScheduledRowActions
														row={row}
														onCancel={() => onCancel(row)}
													/>
												</div>
											) : null}
										</div>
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
									</MutedWhenSuperseded>
								</article>
							);
						})}
					</CardContent>
				</Card>
			))}
		</div>
	);
};
