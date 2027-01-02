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
	DrawerFooter,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';
import { useMediaQuery } from '~/lib/hooks/use-media-query';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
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
import {
	formatDayKey,
	formatInZone,
	formatTimeOfDay,
	getBrowserTimeZone,
} from '~/utils/format-time';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import {
	ScheduleFields,
	SchedulePastMessage,
	useScheduleEntry,
} from './_publish-schedule-row';
import { AccountLine, type ScheduleRequest } from './_schedule-request';
import { isMovable, isNotFound, isToCheck } from './_schedule-rules';

type Notice = { key: string; params?: Record<string, number> };

/** What one account goes through, in the words of what the API really does. */
const useMoveLine = (areDatesMixed: boolean) => {
	const { t, i18n } = useTranslation('posts');
	return (row: ScheduledPublicationRow): string => {
		const when = formatInZone(row.scheduledAtUtc, row.timeZone, i18n.language);
		const lines = {
			scheduled: areDatesMixed ? when : '',
			paused: areDatesMixed
				? t('move-schedule-line-paused-dated', { when })
				: t('move-schedule-line-paused'),
			in_progress: t('move-schedule-line-sending'),
			published: t('cancel-schedule-line-published'),
		};
		if (isToCheck(row)) {
			return t('move-schedule-line-to-check');
		}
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
	// A row being sent keeps the form: it says « being sent », not « nothing left ».
	const isBusy = rows.some((row) => row.status === 'in_progress');
	if (rows.some(isMovable) || isBusy) {
		return null;
	}
	return { key: 'move-schedule-nothing-left' };
};

const SENDING_POLL_MS = 3000;
const SENDING_REFUSAL = 'publication-schedule-in-progress';

const refusalKey = (error: unknown): string | undefined => {
	const failure = toApiFailure(error);
	return 'translationKey' in failure ? failure.translationKey : undefined;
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
		const key = refusalKey(error);
		if (key === SENDING_REFUSAL) {
			return t('move-schedule-sending');
		}
		if (key === 'schedule-date-in-past') {
			return t('schedule-past');
		}
		return getLocalizedFailureMessage(failure, { translate });
	};
};

const pad = (value: number) => String(value).padStart(2, '0');

/** An instant as the two fields read it, in the zone of the person. */
const toFields = (at: Date) => ({
	date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
	time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
});

/** The current date, in the zone it was scheduled in; and, when that zone is
 * not the person's, the same instant on the person's clock. */
const CurrentDate = ({ row }: { row: ScheduledPublicationRow }) => {
	const { t, i18n } = useTranslation('posts');
	const mine = getBrowserTimeZone();
	const at = row.scheduledAtUtc;
	const theirs = row.timeZone && row.timeZone !== mine ? row.timeZone : null;
	const sameDay =
		theirs !== null && formatDayKey(at, theirs) === formatDayKey(at, mine);
	const clock = (zone: string) =>
		formatTimeOfDay(at, i18n.language, { timeZone: zone });
	// Madrid and Paris read the same: nothing to add.
	const isSameClock =
		theirs !== null && sameDay && clock(theirs) === clock(mine);
	const yours = sameDay ? clock(mine) : formatInZone(at, mine, i18n.language);

	return (
		<div>
			<p className="text-[13px] font-medium">{t('move-schedule-current')}</p>
			<p className="text-sm" data-testid="tenant-move-schedule-current">
				{formatInZone(at, row.timeZone, i18n.language)}
				{row.timeZone ? ` · ${row.timeZone}` : ''}
				{theirs === null || isSameClock
					? ''
					: ` ${t('move-schedule-at-yours', { when: yours })}`}
			</p>
		</div>
	);
};

type MoveFormProps = {
	rows: ScheduledPublicationRow[] | undefined;
	isPending: boolean;
	isRefreshing: boolean;
	refusal: unknown;
	onEntryChange: (hasEntry: boolean) => void;
	/** The person edits a field: what was refused no longer applies. */
	onEdit: () => void;
	onCancel: () => void;
	onMove: (at: Date) => void;
};

/** What the form shows and does: the fields, the accounts and the sending rule. */
const useMoveForm = ({
	rows,
	isPending,
	isRefreshing,
	refusal,
	onEntryChange,
	onEdit,
	onCancel,
	onMove,
}: MoveFormProps) => {
	const movable = (rows ?? []).filter(isMovable);
	const instants = new Set(movable.map((row) => row.scheduledAtUtc.valueOf()));
	const [first] = movable;
	const isSending = (rows ?? []).some((row) => row.status === 'in_progress');
	// Same time everywhere: the fields start on it, in the zone of the person.
	const uniform = instants.size === 1 ? first : undefined;
	const [changed, setChanged] = useState(false);
	// The refusal the list was seen to be sending under: it may go once that ends.
	const [seenSendingFor, setSeenSendingFor] = useState<unknown>(null);
	if (refusal && isSending && seenSendingFor !== refusal) {
		setSeenSendingFor(refusal);
	}
	// The date the drawer opened on: if it moves meanwhile, the drawer says so.
	const [openedOn, setOpenedOn] = useState<number | null>(null);
	const current = uniform?.scheduledAtUtc.valueOf() ?? null;
	if (openedOn === null && current !== null) {
		setOpenedOn(current);
	}
	const { read, fields } = useScheduleEntry({
		initial: uniform ? toFields(uniform.scheduledAtUtc) : undefined,
		onEdit,
		onEntryChange: (next) => {
			setChanged(next);
			onEntryChange(next);
		},
	});
	return {
		rows: rows ?? [],
		uniform,
		// The refusal stays until the next edit, or until the list was seen to be
		// sending and then no longer is.
		refusal:
			refusalKey(refusal) === SENDING_REFUSAL &&
			seenSendingFor === refusal &&
			!isSending &&
			!isRefreshing
				? null
				: refusal,
		isSending,
		fields,
		dateChangedMeanwhile:
			openedOn !== null && current !== null && current !== openedOn,
		hasMixedTimes: instants.size > 1,
		canSave: !isPending && !isSending && changed,
		cancel: onCancel,
		save: () => {
			const at = read();
			if (at) {
				onMove(at);
			}
		},
	};
};

type MoveFormModel = ReturnType<typeof useMoveForm>;

/** The words and fields of the form, for the drawer body and the sheet alike. */
const MoveFields = ({ model }: { model: MoveFormModel }) => {
	const { t } = useTranslation('posts');
	const moveLine = useMoveLine(model.hasMixedTimes);

	return (
		<>
			{model.uniform ? (
				<CurrentDate row={model.uniform} />
			) : (
				<p className="text-sm">{t('move-schedule-mixed')}</p>
			)}
			{model.dateChangedMeanwhile ? (
				<p role="status" className="text-xs text-muted-foreground">
					{t('move-schedule-changed')}
				</p>
			) : null}
			<div>
				<p className="mb-1 text-[13px] font-medium">
					{t('move-schedule-accounts')}
				</p>
				<ul
					data-testid="tenant-move-schedule-accounts"
					className="max-h-[min(24rem,40dvh)] overflow-y-auto rounded-[var(--publy-radius-medium-control)] border bg-background"
				>
					{model.rows.map((row) => (
						<AccountLine key={row.id} row={row} line={moveLine(row)} />
					))}
				</ul>
			</div>
			<ScheduleFields label={t('move-schedule-new')} model={model.fields} />
			<p className="text-xs text-muted-foreground">
				{t('move-schedule-zone', { zone: getBrowserTimeZone() })}
			</p>
		</>
	);
};

/** What stands in the way, always in view: in the footer, above the buttons. */
const MoveNotes = ({ model }: { model: MoveFormModel }) => {
	const { t } = useTranslation('posts');
	const failureText = useFailureText();
	if (model.isSending) {
		return (
			<p role="alert" className="publy-field-error">
				{t('move-schedule-sending')}
			</p>
		);
	}
	if (model.refusal) {
		return (
			<p role="alert" className="publy-field-error">
				{failureText(model.refusal)}
			</p>
		);
	}
	return <SchedulePastMessage isPast={model.fields.isPast} />;
};

const MoveButtons = ({ model }: { model: MoveFormModel }) => {
	const { t } = useTranslation(['posts', 'common']);
	return (
		<div className="flex w-full flex-col gap-2">
			<MoveNotes model={model} />
			<div className="flex justify-end gap-2">
				<Button type="button" variant="ghost" onClick={model.cancel}>
					{t('common:cancel')}
				</Button>
				<Button
					type="button"
					disabled={!model.canSave}
					data-testid="tenant-posts-schedule-submit"
					onClick={model.save}
				>
					{t('common:save')}
				</Button>
			</div>
		</div>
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
	/** Reads the accounts again: a refusal may mean they changed. */
	refresh: () => void;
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
	refresh,
}: MoveSubmit) => {
	const { t, i18n } = useTranslation('posts');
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
				toastLocalMutationResult.success(
					t('move-schedule-done'),
					t('move-schedule-done-detail', {
						when: formatInZone(at, getBrowserTimeZone(), i18n.language),
					}),
				);
				guard.setOpen(false, () => finish(true));
			}
		} catch {
			// Said in the drawer, from the mutation's error.
			refresh();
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
		// While a publication is being sent the date cannot change: read again
		// until the sending is over.
		refetchInterval: (current) =>
			current.state.data !== undefined &&
			toScheduledPublicationRows(current.state.data).some(
				(row) => row.status === 'in_progress',
			)
				? SENDING_POLL_MS
				: false,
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
		refresh: () => void query.refetch(),
	});
	const focusBack = () =>
		document.querySelector<HTMLElement>(
			`[data-testid="tenant-schedule-actions-${request?.rowId}"]`,
		) ?? document.querySelector<HTMLElement>('h1');

	const form = useMoveForm({
		rows,
		isPending: mutation.isPending,
		isRefreshing: query.isFetching,
		refusal: mutation.error,
		onEntryChange: setHasEntry,
		onEdit: mutation.reset,
		onCancel: guard.requestClose,
		onMove: move,
	});

	return { isOpen, query, rows, notice, guard, focusBack, form };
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
	return <MoveFields model={drawer.form} />;
};

/** Close under a notice, Cancel and Save under the form, nothing while loading. */
const MoveActions = ({ drawer }: { drawer: MoveDrawerState }) => {
	const { t } = useTranslation(['posts', 'common']);
	if (drawer.notice) {
		return (
			<Button type="button" onClick={drawer.guard.requestClose}>
				{t('common:close')}
			</Button>
		);
	}
	return <MoveButtons model={drawer.form} />;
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
	const { t } = useTranslation('posts');
	const isWide = useMediaQuery('(min-width: 48rem)');
	const drawer = useMoveDrawer(request, onClose);
	const { guard } = drawer;

	const hasActions = drawer.notice !== null || drawer.rows !== undefined;

	if (!isWide) {
		return (
			<BottomSheet
				open={drawer.isOpen}
				onOpenChange={(next) => (next ? undefined : guard.requestClose())}
				title={t('move-schedule')}
				subtitle={t('move-schedule-lead')}
				finalFocus={drawer.focusBack}
			>
				<div className="flex flex-col gap-4 px-2 pt-3 pb-2">
					<MoveBody drawer={drawer} />
				</div>
				{hasActions ? (
					<div className="sticky bottom-0 flex justify-end gap-2 bg-background px-2 pt-2 pb-1">
						<MoveActions drawer={drawer} />
					</div>
				) : null}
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
					<DrawerTitle>{t('move-schedule')}</DrawerTitle>
					<p className="text-sm text-muted-foreground">
						{t('move-schedule-lead')}
					</p>
				</DrawerHeader>
				<DrawerBody>
					<MoveBody drawer={drawer} />
				</DrawerBody>
				{hasActions ? (
					<DrawerFooter>
						<MoveActions drawer={drawer} />
					</DrawerFooter>
				) : null}
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
