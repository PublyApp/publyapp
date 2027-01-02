import { IconCalendarEvent, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import type { ScheduleHandlers } from './_schedule-request';
import { blockedReasonKey } from './_schedule-rules';

/** Why the whole post cannot take an action: a publication being sent stops a
 * date change (the API refuses it as a whole); else nothing of the right state. */
const postReasonKey = (
	rows: ScheduledPublicationRow[],
	allowed: string[],
	stoppedBy?: string,
): string | null => {
	if (stoppedBy && rows.some((row) => row.status === stoppedBy)) {
		return blockedReasonKey(stoppedBy, []);
	}
	const ok = new Set(allowed);
	if (rows.some((row) => row.status && ok.has(row.status))) {
		return null;
	}
	return blockedReasonKey(rows[0]?.status ?? null, allowed);
};

/** « Change the date » and « Cancel the schedule » for the whole post, above
 * its destinations. A greyed action says why, in one line. */
export const PostScheduleActions = ({
	postId,
	rows,
	handlers,
}: {
	postId: string;
	rows: ScheduledPublicationRow[];
	handlers: ScheduleHandlers;
}) => {
	const { t } = useTranslation();
	const live = rows.filter((row) => !row.superseded);
	if (
		!live.some((row) =>
			['scheduled', 'paused', 'in_progress'].includes(row.status ?? ''),
		)
	) {
		return null;
	}
	const actions = [
		{
			name: 'move',
			Icon: IconCalendarEvent,
			reason: postReasonKey(live, ['scheduled', 'paused'], 'in_progress'),
		},
		{ name: 'cancel', Icon: IconX, reason: postReasonKey(live, ['scheduled']) },
	] as const;

	return (
		<div
			className="flex flex-wrap gap-2"
			data-testid="tenant-posts-schedule-actions"
		>
			{actions.map(({ name, Icon, reason }) => (
				<div key={name} className="flex flex-col gap-1">
					<Button
						type="button"
						size="sm"
						variant={name === 'cancel' ? 'destructive' : 'outline'}
						disabled={reason !== null}
						data-testid={`tenant-schedule-actions-post-${name}`}
						aria-describedby={
							reason === null ? undefined : `post-${name}-reason`
						}
						onClick={() => handlers[name]({ id: `post-${name}`, postId })}
					>
						<Icon />
						{t(
							name === 'move' ? 'posts:move-schedule' : 'posts:cancel-schedule',
						)}
					</Button>
					{reason === null ? null : (
						<p
							id={`post-${name}-reason`}
							className="text-xs text-muted-foreground"
						>
							{t(reason)}
						</p>
					)}
				</div>
			))}
		</div>
	);
};
