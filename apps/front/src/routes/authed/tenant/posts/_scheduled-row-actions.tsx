import { IconDots, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { BottomSheet } from '~/components/ui/bottom-sheet';
import { Button } from '~/components/ui/button';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { useMediaQuery } from '~/lib/hooks/use-media-query';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { formatInZone } from '~/utils/format-time';

/** Why a row cannot be cancelled, by its own state; a scheduled row can. */
export const cancelBlockedReasonKey = (
	status: string | null,
): string | null => {
	switch (status) {
		case 'scheduled':
			return null;
		case 'in_progress':
			return 'posts:cancel-schedule-reason-sending';
		case 'paused':
			return 'posts:cancel-schedule-reason-paused';
		case 'published':
			return 'posts:cancel-schedule-reason-published';
		default:
			return 'posts:cancel-schedule-reason-failed';
	}
};

/** The entry, in the menu on a computer and in the sheet on a phone: the label,
 * and under it, in grey, the reason when the row's state forbids it. */
const CancelEntryText = ({ reason }: { reason: string | null }) => {
	const { t } = useTranslation('posts');
	return (
		<span className="flex min-w-0 flex-col">
			<span>{t('posts:cancel-schedule')}</span>
			{reason ? (
				<span className="text-xs font-normal text-muted-foreground">
					{reason}
				</span>
			) : null}
		</span>
	);
};

/**
 * The ⋯ menu of a scheduled publication. The action is for the whole post, so
 * it sits on every row of it. Without the right to publish there is no button.
 * A row whose state forbids it keeps the entry, greyed, with its reason.
 */
export const ScheduledRowActions = ({
	row,
	onCancel,
}: {
	row: ScheduledPublicationRow;
	onCancel: () => void;
}) => {
	const { t, i18n } = useTranslation(['posts', 'common']);
	const { can } = usePermissions();
	const isWide = useMediaQuery('(min-width: 48rem)');
	const [isSheetOpen, setIsSheetOpen] = useState(false);
	if (!can(TENANT_PERMISSION.postsPublish) || !row.postId || row.superseded) {
		return null;
	}

	const reasonKey = cancelBlockedReasonKey(row.status);
	const reason = reasonKey === null ? null : t(reasonKey);
	const name = (row.postBodyPreview ?? '').slice(0, 40);
	const ariaLabel = t('common:actions-for', { name });
	const testId = `tenant-schedule-actions-${row.id}`;

	if (isWide) {
		return (
			<DataTableRowActions ariaLabel={ariaLabel} testId={testId}>
				<DropdownMenuItem
					variant="destructive"
					disabled={reason !== null}
					onClick={onCancel}
					className="h-auto! min-h-8 py-1.5"
				>
					<IconX />
					<CancelEntryText reason={reason} />
				</DropdownMenuItem>
			</DataTableRowActions>
		);
	}

	return (
		<BottomSheet
			open={isSheetOpen}
			onOpenChange={setIsSheetOpen}
			title={name}
			subtitle={[
				row.accountDisplayHandle,
				formatInZone(row.scheduledAtUtc, row.timeZone, i18n.language),
			]
				.filter(Boolean)
				.join(' · ')}
			trigger={
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label={ariaLabel}
					data-testid={testId}
					className="publy-row-action-trigger text-muted-foreground"
				>
					<IconDots className="size-4" />
				</Button>
			}
		>
			<button
				type="button"
				disabled={reason !== null}
				onClick={() => {
					setIsSheetOpen(false);
					onCancel();
				}}
				className="flex min-h-11 items-center gap-3 rounded-[var(--publy-radius-menu-item)] px-2 py-2 text-left text-sm text-destructive disabled:opacity-50"
			>
				<IconX className="size-4 shrink-0" aria-hidden="true" />
				<CancelEntryText reason={reason} />
			</button>
		</BottomSheet>
	);
};
