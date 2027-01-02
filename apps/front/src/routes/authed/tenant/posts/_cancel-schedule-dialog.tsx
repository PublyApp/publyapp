import { skipToken } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { useCancelPostScheduleMutation } from '~/lib/query/tenant-posts';
import {
	type ScheduledPublicationRow,
	tenantScheduledPublicationsApi,
	toScheduledPublicationRows,
} from '~/lib/query/tenant-scheduled-publications';
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';
import { formatInZone } from '~/utils/format-time';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

type CancelRequest = { postId: string; rowId: string; isOpen: boolean };

/** What the page keeps: the post to cancel and the row whose button takes the
 * focus back. The request stays while the window closes, so its list does not
 * empty during the animation. */
export const useCancelScheduleRequest = () => {
	const [request, setRequest] = useState<CancelRequest | null>(null);
	return {
		requestCancel: (row: { id: string; postId: string | null }) => {
			if (row.postId) {
				setRequest({ postId: row.postId, rowId: row.id, isOpen: true });
			}
		},
		dialogProps: {
			request,
			onClose: () =>
				setRequest((current) => current && { ...current, isOpen: false }),
		},
	};
};

const staysLineKey = (status: string | null): string => {
	switch (status) {
		case 'in_progress':
			return 'posts:cancel-schedule-line-sending';
		case 'paused':
			return 'posts:cancel-schedule-line-paused';
		case 'published':
			return 'posts:cancel-schedule-line-published';
		default:
			return 'posts:cancel-schedule-line-failed';
	}
};

/** One account of the post, and what the cancellation does to it. */
const AccountLine = ({ row }: { row: ScheduledPublicationRow }) => {
	const { t, i18n } = useTranslation('posts');
	const line =
		row.status === 'scheduled'
			? t('cancel-schedule-line-removed', {
					when: formatInZone(row.scheduledAtUtc, row.timeZone, i18n.language),
				})
			: t(staysLineKey(row.status));
	return (
		<li className="flex min-h-12 flex-col justify-center border-b px-3 py-2 last:border-b-0">
			<p
				className="truncate text-sm font-medium"
				title={row.accountDisplayHandle ?? undefined}
			>
				{row.accountDisplayHandle ?? '—'}
			</p>
			<p className="truncate text-xs text-muted-foreground">{line}</p>
		</li>
	);
};

/** The answer to the confirm button: one request at a time, and what the window
 * says about a post that is gone. */
const useCancelConfirmation = (
	request: CancelRequest | null,
	onClose: () => void,
) => {
	const tenantId = useResolvedWorkspaceTenantId();
	const mutation = useCancelPostScheduleMutation();
	const failure = mutation.error ? toApiFailure(mutation.error) : null;
	const close = () => {
		mutation.reset();
		onClose();
	};
	// The pending flag of the mutation arrives a tick late: a quick second click
	// must not send again.
	const isSending = useRef(false);
	const confirm = async () => {
		if (!request || !tenantId || isSending.current) {
			return;
		}
		isSending.current = true;
		try {
			await mutation.mutateAsync({ postId: request.postId, tenantId });
			close();
		} catch {
			// A missing post is said in the window; the other refusals are toasted.
		}
		isSending.current = false;
	};

	return {
		tenantId,
		close,
		confirm,
		isPending: mutation.isPending,
		isGone: failure?.kind === 'problem' && failure.status === 404,
	};
};

/** What the window says the cancellation does to the post. It depends on the
 * whole list: until it is here, only what is true anyway. */
const descriptionKey = (
	isListHere: boolean,
	rows: ScheduledPublicationRow[],
): string => {
	if (!isListHere) {
		return 'posts:cancel-schedule-lead';
	}
	if (rows.some((row) => row.status !== 'scheduled')) {
		return 'posts:cancel-schedule-some-stay';
	}
	return 'posts:cancel-schedule-to-drafts';
};

/** The only thing the window has to say when there is nothing to confirm. */
const noticeKey = (isGone: boolean, isUnreadable: boolean): string | null => {
	if (isGone) {
		return 'posts:cancel-schedule-gone';
	}
	return isUnreadable ? 'posts:cancel-schedule-load-failed' : null;
};

/**
 * Confirms cancelling the schedule of a whole post. The queue shows one row per
 * account and only some of them, so the accounts come from the post's own
 * publications: the list is complete, and says what happens to each account.
 */
export const CancelScheduleDialog = ({
	request,
	onClose,
}: {
	request: CancelRequest | null;
	onClose: () => void;
}) => {
	const { t } = useTranslation(['posts', 'common']);
	const { tenantId, close, confirm, isPending, isGone } = useCancelConfirmation(
		request,
		onClose,
	);
	// preload-exempt: read only once a cancellation is requested on a row
	const query = tenantScheduledPublicationsApi.postPublications.useQuery({
		variables:
			request && tenantId ? { postId: request.postId, tenantId } : skipToken,
	});
	const rows = toScheduledPublicationRows(query.data);
	const focusRowMenu = () =>
		document.querySelector<HTMLElement>(
			`[data-testid="tenant-schedule-actions-${request?.rowId}"]`,
		);

	// Nothing to confirm any more: the window only says so, with one button.
	const notice = noticeKey(isGone, query.error !== null);
	if (notice !== null) {
		return (
			<ConfirmDialog
				isOpen={request?.isOpen === true}
				tone="primary"
				title={t(notice)}
				description=""
				confirmLabel={t('common:close')}
				hideCancel
				finalFocus={focusRowMenu}
				onConfirm={close}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						close();
					}
				}}
			/>
		);
	}

	return (
		<ConfirmDialog
			isOpen={request?.isOpen === true}
			title={t('posts:cancel-schedule-title')}
			description={t(descriptionKey(query.data !== undefined, rows))}
			confirmLabel={t('posts:cancel-schedule')}
			cancelLabel={t('posts:cancel-schedule-keep')}
			isPending={isPending}
			isConfirmDisabled={query.data === undefined}
			finalFocus={focusRowMenu}
			onConfirm={() => void confirm()}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					close();
				}
			}}
		>
			<QueryDisplay query={query} variant="inline" EmptySlot={null}>
				<ul
					data-testid="tenant-cancel-schedule-accounts"
					className="max-h-[min(24rem,40dvh)] overflow-y-auto rounded-[var(--publy-radius-medium-control)] border bg-background"
				>
					{rows.map((row) => (
						<AccountLine key={row.id} row={row} />
					))}
				</ul>
			</QueryDisplay>
		</ConfirmDialog>
	);
};
