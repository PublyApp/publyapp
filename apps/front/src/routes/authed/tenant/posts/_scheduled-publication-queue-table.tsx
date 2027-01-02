import { IconListCheck } from '@tabler/icons-react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { NO_NARROWING } from '~/components/list/list-narrowing';
import type { QueryDisplayQuery } from '~/components/query-display';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTable } from '~/components/table/data-table';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import {
	CancelScheduleDialog,
	useCancelScheduleRequest,
} from './_cancel-schedule-dialog';
import { makeQueuePhoneCard } from './_queue-phone-card';
import {
	MutedWhenSuperseded,
	ScheduledPublicationCause,
	ScheduledPublicationCustomized,
	ScheduledPublicationStatus,
	ScheduledPublicationTime,
} from './_scheduled-publication-display';
import { ScheduledRowActions } from './_scheduled-row-actions';

type QueuePagination = {
	pageIndex: number;
	size: number;
	hasPreviousPage: boolean;
	hasNextPage: boolean;
	isPaginationPending: boolean;
	onNextPage: () => void;
	onPreviousPage: () => void;
	onSizeChange: (size: number) => void;
};

const ignoreSortChange = () => undefined;

export const ScheduledPublicationQueueTable = ({
	query,
	rows,
	pagination,
}: {
	query: QueryDisplayQuery;
	rows: ScheduledPublicationRow[];
	pagination: QueuePagination;
}) => {
	const { t } = useTranslation(['posts', 'common']);
	const mayCancel = usePermissions().can(TENANT_PERMISSION.postsPublish);
	const { requestCancel, dialogProps } = useCancelScheduleRequest();
	const columns: ColumnDef<ScheduledPublicationRow>[] = [
		{
			id: 'post',
			header: t('queue-post-label'),
			enableSorting: false,
			meta: { icon: COLUMN_ICONS.post, width: 'fluid' },
			cell: ({ row }) => {
				const { postId, postBodyPreview, superseded, accountDisplayHandle } =
					row.original;
				// The account column folds under the post when it is hidden.
				const inlineAccount = accountDisplayHandle ? (
					<span className="hidden items-center gap-1 text-xs text-muted-foreground [[data-hidden-columns~=account]_&]:flex">
						<span className="min-w-0 truncate" title={accountDisplayHandle}>
							{accountDisplayHandle}
						</span>
						<span className="shrink-0">
							<ScheduledPublicationCustomized
								customized={row.original.customized}
							/>
						</span>
					</span>
				) : null;
				const content = (
					<span
						className="block min-w-0 truncate"
						title={postBodyPreview ?? undefined}
					>
						{postBodyPreview ?? '—'}
					</span>
				);

				// The queue links a scheduled publication's post to its edit page
				// so the operator can resolve it directly from the queue (queue↔
				// calendar parity). Rows without a post id stay plain text.
				if (postId) {
					return (
						<MutedWhenSuperseded superseded={superseded}>
							<Link
								title={t('posts:publication-open-post')}
								to="/tenant/posts/$postId/edit"
								params={{ postId }}
								className="publy-record-link"
							>
								{content}
							</Link>
							{inlineAccount}
						</MutedWhenSuperseded>
					);
				}

				return (
					<MutedWhenSuperseded superseded={superseded}>
						{content}
						{inlineAccount}
					</MutedWhenSuperseded>
				);
			},
		},
		{
			id: 'account',
			header: t('queue-account-label'),
			enableSorting: false,
			meta: { icon: COLUMN_ICONS.account, width: 190, hideBelow: 1024 },
			cell: ({ row }) => (
				<MutedWhenSuperseded superseded={row.original.superseded}>
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="min-w-0 truncate">
							{row.original.accountDisplayHandle ?? '—'}
						</span>
						<ScheduledPublicationCustomized
							customized={row.original.customized}
						/>
					</div>
				</MutedWhenSuperseded>
			),
		},
		{
			id: 'status',
			header: t('queue-status-label'),
			enableSorting: false,
			meta: { icon: COLUMN_ICONS.status, width: 200 },
			cell: ({ row }) => (
				<MutedWhenSuperseded superseded={row.original.superseded}>
					<div className="flex flex-col items-start gap-1">
						<ScheduledPublicationStatus row={row.original} />
						<ScheduledPublicationCause
							status={row.original.status}
							cause={row.original.lastError}
							category={row.original.failureCategory}
							reason={row.original.failureReason}
							detail={row.original.failureDetail}
							postId={row.original.postId}
							accountLabel={row.original.accountDisplayHandle}
							accountProvider={row.original.accountProvider}
							superseded={row.original.superseded}
						/>
					</div>
				</MutedWhenSuperseded>
			),
		},
		{
			id: 'scheduled_at',
			header: t('queue-scheduled-label'),
			enableSorting: false,
			meta: {
				icon: COLUMN_ICONS.date,
				width: 210,
				cellClassName: 'whitespace-nowrap',
			},
			cell: ({ row }) => (
				<MutedWhenSuperseded superseded={row.original.superseded}>
					<ScheduledPublicationTime row={row.original} />
				</MutedWhenSuperseded>
			),
		},
	];
	// Who may not publish gets no menu, and no empty column.
	if (mayCancel) {
		columns.push({
			id: 'actions',
			header: () => <span className="sr-only">{t('common:actions')}</span>,
			enableSorting: false,
			meta: { icon: COLUMN_ICONS.actions, width: 40, align: 'center' },
			cell: ({ row }) => (
				<ScheduledRowActions
					row={row.original}
					onCancel={() => requestCancel(row.original)}
				/>
			),
		});
	}

	return (
		<>
			<DataTable
				testId="tenant-posts-queue-table"
				ariaLabel={t('common:queue')}
				columns={columns}
				phoneCard={makeQueuePhoneCard(t, mayCancel ? requestCancel : undefined)}
				rows={rows}
				query={query}
				narrowing={NO_NARROWING}
				pagination={{
					pageIndex: pagination.pageIndex,
					hasPreviousPage: pagination.hasPreviousPage,
					hasNextPage: pagination.hasNextPage,
					isPaginationPending: pagination.isPaginationPending,
					onNextPage: pagination.onNextPage,
					onPreviousPage: pagination.onPreviousPage,
				}}
				emptyIcon={IconListCheck}
				emptyTitle={t('queue-empty-title')}
				emptyContent={t('queue-empty-description')}
				sort={{ id: 'scheduled_at', order: 'asc' }}
				onSortChange={ignoreSortChange}
				size={pagination.size}
				onSizeChange={pagination.onSizeChange}
				getRowLabel={(row) => row.postBodyPreview ?? row.id}
			/>
			<CancelScheduleDialog {...dialogProps} />
		</>
	);
};
