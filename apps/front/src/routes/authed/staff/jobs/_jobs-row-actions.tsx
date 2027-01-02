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
	const requeueBlocked =
		Boolean(row.requeuedAt) || permissionsPending || permissionsDenied;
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
			<ResponsiveRowActions.Item
				icon={IconRotateClockwise}
				data-testid={`dead-letter-requeue-${row.id}`}
				disabled={requeueBlocked}
				reason={
					permissionsPending || permissionsDenied ? explanation : undefined
				}
				onSelect={() => onRequeue(row)}
			>
				{t('common:action-requeue')}
			</ResponsiveRowActions.Item>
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
	const updateBlocked = permissionsPending || updateDenied;
	const triggerBlocked = permissionsPending || triggerDenied;
	return (
		<ResponsiveRowActions.Root
			ariaLabel={row.jobKey ?? row.id}
			subtitle={row.cronExpression ?? undefined}
		>
			<ResponsiveRowActions.Item
				icon={IconCalendarCog}
				data-testid={`system-job-edit-cron-${row.id}`}
				disabled={updateBlocked}
				reason={updateBlocked ? explanation : undefined}
				onSelect={() => onEditCron(row)}
			>
				{t('staff-jobs:action-edit-cron')}
			</ResponsiveRowActions.Item>
			<ResponsiveRowActions.Item
				icon={IconPlayerPlay}
				data-testid={`system-job-trigger-${row.id}`}
				disabled={triggerBlocked}
				reason={triggerBlocked ? explanation : undefined}
				onSelect={() => onTriggerNow(row)}
			>
				{t('staff-jobs:action-trigger-now')}
			</ResponsiveRowActions.Item>
		</ResponsiveRowActions.Root>
	);
};
