import { IconDots, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { BottomSheet } from '~/components/ui/bottom-sheet';
import { Button } from '~/components/ui/button';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { useMediaQuery } from '~/lib/hooks/use-media-query';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { formatInZone } from '~/utils/format-time';

/** Why a row cannot be cancelled, by its own state; a scheduled row can. */
const cancelBlockedReasonKey = (status: string | null): string | null => {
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

/** The grey line under a greyed entry: why the row's state forbids it. */
const ReasonLine = ({ id, reason }: { id: string; reason: string }) => (
	<p
		id={id}
		className="pr-2.5 pb-1.5 pl-[33px] text-xs whitespace-nowrap text-muted-foreground"
	>
		{reason}
	</p>
);

/**
 * The ⋯ menu of a scheduled publication. The action is for the whole post, so
 * it sits on every row of it; the page only offers it to who may publish. A row
 * whose state forbids it keeps the entry, greyed, with its reason.
 */
export const ScheduledRowActions = ({
	row,
	onCancel,
}: {
	row: ScheduledPublicationRow;
	onCancel: () => void;
}) => {
	const { t, i18n } = useTranslation(['posts', 'common']);
	const isWide = useMediaQuery('(min-width: 48rem)');
	const [isSheetOpen, setIsSheetOpen] = useState(false);
	if (!row.postId || row.superseded) {
		return null;
	}

	const reasonKey = cancelBlockedReasonKey(row.status);
	const reason = reasonKey === null ? null : t(reasonKey);
	const name = (row.postBodyPreview ?? '').slice(0, 40);
	const ariaLabel = t('common:actions-for', { name });
	const testId = `tenant-schedule-actions-${row.id}`;
	const reasonId = `${testId}-reason`;

	if (isWide) {
		return (
			<DataTableRowActions ariaLabel={ariaLabel} testId={testId}>
				<DropdownMenuItem
					variant="destructive"
					disabled={reason !== null}
					onClick={onCancel}
					aria-describedby={reason === null ? undefined : reasonId}
				>
					<IconX />
					{t('posts:cancel-schedule')}
				</DropdownMenuItem>
				{reason === null ? null : <ReasonLine id={reasonId} reason={reason} />}
			</DataTableRowActions>
		);
	}

	return (
		<BottomSheet
			open={isSheetOpen}
			onOpenChange={setIsSheetOpen}
			title={(row.postBodyPreview ?? '').slice(0, 120)}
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
					className="publy-row-action-trigger size-11 text-muted-foreground"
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
				aria-describedby={reason === null ? undefined : reasonId}
				className="flex min-h-11 items-center gap-3 rounded-[var(--publy-radius-menu-item)] px-2 text-left text-sm text-destructive disabled:opacity-50"
			>
				<IconX className="size-4 shrink-0" aria-hidden="true" />
				{t('posts:cancel-schedule')}
			</button>
			{reason === null ? null : <ReasonLine id={reasonId} reason={reason} />}
		</BottomSheet>
	);
};
