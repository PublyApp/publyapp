import { IconCalendarEvent, IconDots, IconX } from '@tabler/icons-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { BottomSheet } from '~/components/ui/bottom-sheet';
import { Button } from '~/components/ui/button';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { useMediaQuery } from '~/lib/hooks/use-media-query';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { cn } from '~/lib/utils';
import { formatInZone } from '~/utils/format-time';

import type { ScheduleHandlers } from './_schedule-request';
import { isToCheck } from './_schedule-rules';

/** Why a row's state forbids an action (`allowed` are the states that do not). */
const blockedReasonKey = (
	status: string | null,
	allowed: string[],
): string | null => {
	if (status !== null && allowed.includes(status)) {
		return null;
	}
	switch (status) {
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

const ACTIONS = [
	{
		name: 'move',
		labelKey: 'posts:move-schedule',
		Icon: IconCalendarEvent,
		allowed: ['scheduled', 'paused'],
	},
	{
		name: 'cancel',
		labelKey: 'posts:cancel-schedule',
		Icon: IconX,
		allowed: ['scheduled'],
	},
] as const;

type Entry = (typeof ACTIONS)[number] & {
	text: string;
	reason: string | null;
	reasonId: string;
	run: () => void;
};

/** The two entries of a row, each with the reason its state may forbid it. */
const useEntries = (
	row: ScheduledPublicationRow,
	handlers: ScheduleHandlers,
	testId: string,
): Entry[] => {
	const { t } = useTranslation('posts');
	return ACTIONS.map((action) => {
		const key =
			action.name === 'move' && isToCheck(row)
				? 'posts:move-schedule-reason-to-check'
				: blockedReasonKey(row.status, [...action.allowed]);
		return {
			...action,
			text: t(action.labelKey),
			reason: key === null ? null : t(key),
			reasonId: `${testId}-${action.name}-reason`,
			run: () => handlers[action.name](row),
		};
	});
};

const MenuEntries = ({ entries }: { entries: Entry[] }) =>
	entries.map((entry) => (
		<Fragment key={entry.name}>
			<DropdownMenuItem
				variant={entry.name === 'cancel' ? 'destructive' : undefined}
				disabled={entry.reason !== null}
				onClick={entry.run}
				aria-describedby={entry.reason === null ? undefined : entry.reasonId}
			>
				<entry.Icon />
				{entry.text}
			</DropdownMenuItem>
			{entry.reason === null ? null : (
				<ReasonLine id={entry.reasonId} reason={entry.reason} />
			)}
		</Fragment>
	));

const SheetEntries = ({
	entries,
	onPick,
}: {
	entries: Entry[];
	onPick: () => void;
}) =>
	entries.map((entry) => (
		<Fragment key={entry.name}>
			<button
				type="button"
				disabled={entry.reason !== null}
				onClick={() => {
					onPick();
					entry.run();
				}}
				aria-describedby={entry.reason === null ? undefined : entry.reasonId}
				className={cn(
					'flex min-h-11 items-center gap-3 rounded-[var(--publy-radius-menu-item)] px-2 text-left text-sm disabled:opacity-50',
					entry.name === 'cancel' && 'text-destructive',
				)}
			>
				<entry.Icon className="size-4 shrink-0" aria-hidden="true" />
				{entry.text}
			</button>
			{entry.reason === null ? null : (
				<ReasonLine id={entry.reasonId} reason={entry.reason} />
			)}
		</Fragment>
	));

/**
 * The ⋯ menu of a scheduled publication. Both actions are for the whole post,
 * so they sit on every row of it; the page only offers them to who may
 * publish. A row whose state forbids an action keeps the entry, greyed, with
 * its reason.
 */
export const ScheduledRowActions = ({
	row,
	handlers,
}: {
	row: ScheduledPublicationRow;
	handlers: ScheduleHandlers;
}) => {
	const { t, i18n } = useTranslation(['posts', 'common']);
	const isWide = useMediaQuery('(min-width: 48rem)');
	const [isSheetOpen, setIsSheetOpen] = useState(false);
	const testId = `tenant-schedule-actions-${row.id}`;
	const entries = useEntries(row, handlers, testId);
	if (!row.postId || row.superseded) {
		return null;
	}

	const ariaLabel = t('common:actions-for', {
		name: (row.postBodyPreview ?? '').slice(0, 40),
	});
	if (isWide) {
		return (
			<DataTableRowActions ariaLabel={ariaLabel} testId={testId}>
				<MenuEntries entries={entries} />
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
					className="size-11 rounded-[10px] text-muted-foreground"
				>
					<IconDots className="size-4" />
				</Button>
			}
		>
			<SheetEntries entries={entries} onPick={() => setIsSheetOpen(false)} />
		</BottomSheet>
	);
};
