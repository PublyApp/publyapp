import {
	IconCalendarCog,
	IconEye,
	IconPlayerPlay,
	IconRotateClockwise,
} from '@tabler/icons-react';
import * as ResponsiveRowActions from '~/components/table/responsive-row-actions';
import type {
	StaffDeadLetterRow,
	StaffJobQueueRow,
	StaffSystemJobDefinitionRow,
} from '~/lib/query/staff-jobs';

type Translate = (key: string, options?: Record<string, unknown>) => string;

export const QueueRowActions = ({
	row,
	t,
	onInspect,
}: {
	row: StaffJobQueueRow;
	t: Translate;
	onInspect: (row: StaffJobQueueRow) => void;
}) => (
	<ResponsiveRowActions.Root
		ariaLabel={row.jobType ?? row.id}
		subtitle={row.tenantName ?? undefined}
	>
		<ResponsiveRowActions.Item
			icon={IconEye}
			data-testid={`queue-inspect-${row.id}`}
			onSelect={() => onInspect(row)}
		>
			{t('common:action-inspect')}
		</ResponsiveRowActions.Item>
	</ResponsiveRowActions.Root>
);

export const DeadLetterRowActions = ({
	row,
	t,
	onInspect,
	onRequeue,
	permissionsPending,
	permissionsDenied,
	explanation,
}: {
	row: StaffDeadLetterRow;
	t: Translate;
	onInspect: (row: StaffDeadLetterRow) => void;
	onRequeue: (row: StaffDeadLetterRow) => void;
	permissionsPending: boolean;
	permissionsDenied: boolean;
	explanation?: string;
}) => {
	// No right = no entry; rights still loading, or a state (already requeued), = greyed with its reason.
	const mayRequeue = permissionsPending || !permissionsDenied;
	const requeueBlocked = Boolean(row.requeuedAt) || permissionsPending;
	const requeueWaitReason = permissionsPending ? explanation : undefined;
	// A state (already requeued) comes before the wait for the rights.
	const requeueReason = row.requeuedAt
		? t('staff-jobs:action-requeue-already')
		: requeueWaitReason;
	return (
		<ResponsiveRowActions.Root
			ariaLabel={row.jobType ?? row.id}
			subtitle={row.tenantName ?? undefined}
		>
			<ResponsiveRowActions.Item
				icon={IconEye}
				data-testid={`dead-letter-inspect-${row.id}`}
				onSelect={() => onInspect(row)}
			>
				{t('common:action-inspect')}
			</ResponsiveRowActions.Item>
			{mayRequeue ? (
				<ResponsiveRowActions.Item
					icon={IconRotateClockwise}
					data-testid={`dead-letter-requeue-${row.id}`}
					disabled={requeueBlocked}
					reason={requeueReason}
					onSelect={() => onRequeue(row)}
				>
					{t('common:action-requeue')}
				</ResponsiveRowActions.Item>
			) : null}
		</ResponsiveRowActions.Root>
	);
};

export const SystemJobRowActions = ({
	row,
	t,
	permissionsPending,
	updateDenied,
	triggerDenied,
	explanation,
	onEditCron,
	onTriggerNow,
}: {
	row: StaffSystemJobDefinitionRow;
	t: Translate;
	permissionsPending: boolean;
	updateDenied: boolean;
	triggerDenied: boolean;
	explanation?: string;
	onEditCron: (row: StaffSystemJobDefinitionRow) => void;
	onTriggerNow: (row: StaffSystemJobDefinitionRow) => void;
}) => {
	// No right = no entry; rights still loading = greyed with the reason; nothing left = no menu.
	const mayUpdate = permissionsPending || !updateDenied;
	const mayTrigger = permissionsPending || !triggerDenied;
	if (!mayUpdate && !mayTrigger) {
		return null;
	}
	return (
		<ResponsiveRowActions.Root
			ariaLabel={row.jobKey ?? row.id}
			subtitle={row.cronExpression ?? undefined}
		>
			{mayUpdate ? (
				<ResponsiveRowActions.Item
					icon={IconCalendarCog}
					data-testid={`system-job-edit-cron-${row.id}`}
					disabled={permissionsPending}
					reason={permissionsPending ? explanation : undefined}
					onSelect={() => onEditCron(row)}
				>
					{t('staff-jobs:action-edit-cron')}
				</ResponsiveRowActions.Item>
			) : null}
			{mayTrigger ? (
				<ResponsiveRowActions.Item
					icon={IconPlayerPlay}
					data-testid={`system-job-trigger-${row.id}`}
					disabled={permissionsPending}
					reason={permissionsPending ? explanation : undefined}
					onSelect={() => onTriggerNow(row)}
				>
					{t('staff-jobs:action-trigger-now')}
				</ResponsiveRowActions.Item>
			) : null}
		</ResponsiveRowActions.Root>
	);
};
