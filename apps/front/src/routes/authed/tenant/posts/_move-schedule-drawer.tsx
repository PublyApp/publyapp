import { skipToken, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { BottomSheet } from '~/components/ui/bottom-sheet';
import { Button } from '~/components/ui/button';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';
import { useMediaQuery } from '~/lib/hooks/use-media-query';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import {
	invalidateAfterScheduleChange,
	useMovePostScheduleMutation,
} from '~/lib/query/tenant-posts';
import {
	type ScheduledPublicationRow,
	tenantScheduledPublicationsApi,
	toScheduledPublicationRows,
} from '~/lib/query/tenant-scheduled-publications';
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';
import { formatInZone, getBrowserTimeZone } from '~/utils/format-time';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { PublishScheduleRow } from './_publish-schedule-row';
import { AccountLine, type ScheduleRequest } from './_schedule-request';
import { isNotFound } from './_schedule-rules';

/** The states the API moves: it sets them to « scheduled » at the new date. */
const isMovable = (row: ScheduledPublicationRow) =>
	row.status === 'scheduled' || row.status === 'paused';

type Notice = { key: string; params?: Record<string, number> };

/** What one account goes through, in the words of what the API really does. */
const useMoveLine = (areDatesMixed: boolean) => {
	const { t, i18n } = useTranslation('posts');
	return (row: ScheduledPublicationRow): string => {
		const when = formatInZone(row.scheduledAtUtc, row.timeZone, i18n.language);
		const lines = {
			scheduled: areDatesMixed ? when : '',
			paused: t('move-schedule-line-paused', { when }),
			in_progress: t('move-schedule-line-sending'),
			published: t('cancel-schedule-line-published'),
		};
		const status = row.status ?? '';
		if (status in lines) {
			return lines[status as keyof typeof lines];
		}
		return t('cancel-schedule-line-failed');
	};
};

/** What the drawer says when there is no form: the post is gone, its accounts
 * cannot be read, or nothing is left to move. */
const noticeOf = (
	rows: ScheduledPublicationRow[] | undefined,
	error: unknown,
	isGone: boolean,
): Notice | null => {
	if (isGone || isNotFound(error)) {
		return { key: 'cancel-schedule-gone' };
	}
	if (rows === undefined) {
		return error ? { key: 'move-schedule-load-failed' } : null;
	}
	return rows.some(isMovable) ? null : { key: 'move-schedule-nothing-left' };
};

/** The words for a refusal or a lost answer of the server. */
const useFailureText = () => {
	const { t } = useTranslation('posts');
	const translate = useResponseMessageTranslator();
	return (error: unknown): string => {
		const failure = toApiFailure(error);
		if (failure.kind === 'network' || failure.kind === 'unknown') {
			return t('move-schedule-lost');
		}
		const key =
			'translationKey' in failure ? failure.translationKey : undefined;
		if (key === 'publication-schedule-in-progress') {
			return t('move-schedule-sending');
		}
		if (key === 'schedule-date-in-past') {
			return t('schedule-past');
		}
		return getLocalizedFailureMessage(failure, { translate });
	};
};

const MoveForm = ({
	rows,
	isPending,
	refusal,
	onEntryChange,
	onMove,
}: {
	rows: ScheduledPublicationRow[];
	isPending: boolean;
	refusal: unknown;
	onEntryChange: (hasEntry: boolean) => void;
	onMove: (at: Date) => void;
}) => {
	const { t, i18n } = useTranslation('posts');
	const failureText = useFailureText();
	const movable = rows.filter(isMovable);
	const instants = new Set(movable.map((row) => row.scheduledAtUtc.valueOf()));
	const [first] = movable;
	const zone = getBrowserTimeZone();
	const isSending = rows.some((row) => row.status === 'in_progress');
	const moveLine = useMoveLine(instants.size > 1);

	return (
		<>
			{instants.size === 1 && first ? (
				<div>
					<p className="text-[13px] font-medium">
						{t('move-schedule-current')}
					</p>
					<p className="text-sm">
						{formatInZone(first.scheduledAtUtc, first.timeZone, i18n.language)}
						{first.timeZone ? ` · ${first.timeZone}` : ''}
					</p>
				</div>
			) : (
				<p className="text-sm">{t('move-schedule-mixed')}</p>
			)}
			<div>
				<p className="mb-1 text-[13px] font-medium">
					{t('move-schedule-accounts')}
				</p>
				<ul
					data-testid="tenant-move-schedule-accounts"
					className="max-h-[min(24rem,40dvh)] overflow-y-auto rounded-[var(--publy-radius-medium-control)] border bg-background"
				>
					{rows.map((row) => (
						<AccountLine key={row.id} row={row} line={moveLine(row)} />
					))}
				</ul>
			</div>
			<PublishScheduleRow
				disabled={isPending || isSending}
				label={t('move-schedule-new')}
				submitLabel={t('move-schedule')}
				onEntryChange={onEntryChange}
				onSchedule={onMove}
			/>
			<p className="text-xs text-muted-foreground">
				{t('move-schedule-zone', { zone })}
			</p>
			{isSending ? (
				<p role="alert" className="publy-field-error">
					{t('move-schedule-sending')}
				</p>
			) : null}
			{refusal ? (
				<p role="alert" className="publy-field-error">
					{failureText(refusal)}
				</p>
			) : null}
		</>
	);
};

type MoveSubmit = {
	request: ScheduleRequest | null;
	tenantId: string | null;
	rows: ScheduledPublicationRow[] | undefined;
	mutation: ReturnType<typeof useMovePostScheduleMutation>;
	guard: ReturnType<typeof useUnsavedChangesGuard>;
	setHasEntry: (hasEntry: boolean) => void;
	setAnswer: (answer: Notice) => void;
	finish: (isDone?: boolean) => void;
};

/** Sends the new date, then says what the server did with it. */
const useMoveSubmit = ({
	request,
	tenantId,
	rows,
	mutation,
	guard,
	setHasEntry,
	setAnswer,
	finish,
}: MoveSubmit) => {
	const say = (next: Notice) => {
		setHasEntry(false);
		setAnswer(next);
	};
	const move = async (at: Date) => {
		if (!request || !tenantId || !rows) {
			return;
		}
		try {
			const done = await mutation.mutateAsync({
				postId: request.postId,
				tenantId,
				scheduledAt: at.toISOString(),
				timeZone: getBrowserTimeZone(),
			});
			const moved = done?.publications?.length ?? 0;
			const total = rows.filter(isMovable).length;
			if (moved === 0) {
				say({ key: 'move-schedule-nothing-moved' });
			} else if (moved < total) {
				say({ key: 'move-schedule-partial', params: { moved, total } });
			} else {
				guard.setOpen(false, () => finish(true));
			}
		} catch {
			// Said in the drawer, from the mutation's error.
		}
	};
	return (at: Date) => void move(at);
};

/** The drawer's state: what it says, what it sends, how it closes. */
const useMoveDrawer = (
	request: ScheduleRequest | null,
	onClose: (isDone?: boolean) => void,
) => {
	const queryClient = useQueryClient();
	const tenantId = useResolvedWorkspaceTenantId();
	const mutation = useMovePostScheduleMutation();
	const [hasEntry, setHasEntry] = useState(false);
	const [answer, setAnswer] = useState<Notice | null>(null);
	const isOpen = request?.isOpen === true;
	// preload-exempt: read only once a date change is requested on a row
	const query = tenantScheduledPublicationsApi.postPublications.useQuery({
		variables:
			request && tenantId ? { postId: request.postId, tenantId } : skipToken,
		// Frozen while the drawer closes: the refresh after the answer must not change what it shows.
		enabled: isOpen,
	});
	const rows =
		query.data === undefined
			? undefined
			: toScheduledPublicationRows(query.data);
	const notice =
		answer ?? noticeOf(rows, query.error, isNotFound(mutation.error));

	const finish = (isDone?: boolean) => {
		mutation.reset();
		setHasEntry(false);
		setAnswer(null);
		onClose(isDone);
	};
	const guard = useUnsavedChangesGuard({
		isOpen,
		isDirty: hasEntry,
		onOpenChange: (next) => {
			if (!next) {
				if (notice && tenantId) {
					// What the screen shows may be older than the server.
					void invalidateAfterScheduleChange(queryClient, tenantId);
				}
				finish();
			}
		},
	});
	const move = useMoveSubmit({
		request,
		tenantId,
		rows,
		mutation,
		guard,
		setHasEntry,
		setAnswer,
		finish,
	});
	const focusBack = () =>
		document.querySelector<HTMLElement>(
			`[data-testid="tenant-schedule-actions-${request?.rowId}"]`,
		) ?? document.querySelector<HTMLElement>('h1');

	return {
		isOpen,
		query,
		rows,
		notice,
		guard,
		focusBack,
		isPending: mutation.isPending,
		refusal: mutation.error,
		setHasEntry,
		move,
	};
};

type MoveDrawerState = ReturnType<typeof useMoveDrawer>;

const MoveBody = ({ drawer }: { drawer: MoveDrawerState }) => {
	const { t } = useTranslation('posts');
	if (drawer.notice) {
		return (
			<p role="status" data-testid="tenant-move-schedule-notice">
				{t(drawer.notice.key, drawer.notice.params)}
			</p>
		);
	}
	if (drawer.rows === undefined) {
		return (
			<QueryDisplay query={drawer.query} variant="inline" EmptySlot={null}>
				{null}
			</QueryDisplay>
		);
	}
	return (
		<MoveForm
			rows={drawer.rows}
			isPending={drawer.isPending}
			refusal={drawer.refusal}
			onEntryChange={drawer.setHasEntry}
			onMove={drawer.move}
		/>
	);
};

/**
 * Moves the date of a whole post: the API gives one instant and zone to every
 * scheduled or paused publication and refuses while one is being sent, so the
 * accounts come from the post's own publications and the drawer says which
 * ones move, which stay, and what has changed since it opened.
 */
export const MoveScheduleDrawer = ({
	request,
	onClose,
}: {
	request: ScheduleRequest | null;
	onClose: (isDone?: boolean) => void;
}) => {
	const { t } = useTranslation(['posts', 'common']);
	const isWide = useMediaQuery('(min-width: 48rem)');
	const drawer = useMoveDrawer(request, onClose);
	const { guard } = drawer;
	const body = (
		<>
			<MoveBody drawer={drawer} />
			{drawer.notice ? (
				<Button type="button" onClick={guard.requestClose}>
					{t('common:close')}
				</Button>
			) : null}
		</>
	);

	if (!isWide) {
		return (
			<BottomSheet
				open={drawer.isOpen}
				onOpenChange={(next) => (next ? undefined : guard.requestClose())}
				title={t('posts:move-schedule')}
				subtitle={t('posts:move-schedule-lead')}
				finalFocus={drawer.focusBack}
			>
				<div className="flex flex-col gap-4 overflow-y-auto px-2 pb-2">
					{body}
				</div>
				<UnsavedChangesDialogs {...guard.dialogs} />
			</BottomSheet>
		);
	}
	return (
		<Drawer
			open={drawer.isOpen}
			onOpenChange={(next) => (next ? undefined : guard.requestClose())}
		>
			<DrawerContent
				data-testid="tenant-move-schedule-drawer"
				finalFocus={drawer.focusBack}
			>
				<DrawerHeader>
					<DrawerTitle>{t('posts:move-schedule')}</DrawerTitle>
					<p className="text-sm text-muted-foreground">
						{t('posts:move-schedule-lead')}
					</p>
				</DrawerHeader>
				<DrawerBody>{body}</DrawerBody>
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
