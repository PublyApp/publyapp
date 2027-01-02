import { useState } from 'react';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

export type ScheduleRequest = {
	postId: string;
	rowId: string;
	isOpen: boolean;
	isDone?: boolean;
};

/** What the page keeps: the post to act on and the row whose button takes the
 * focus back. The request stays while the window closes, so its list does not
 * empty during the animation. */
export const useScheduleRequest = () => {
	const [request, setRequest] = useState<ScheduleRequest | null>(null);
	return {
		requestSchedule: (row: { id: string; postId: string | null }) => {
			if (row.postId) {
				setRequest({ postId: row.postId, rowId: row.id, isOpen: true });
			}
		},
		dialogProps: {
			request,
			onClose: (isDone?: boolean) =>
				setRequest(
					(current) => current && { ...current, isOpen: false, isDone },
				),
		},
	};
};

/** What a row's menu (or the page) can ask for: each opens its own window. */
export type ScheduleHandlers = {
	cancel: (row: { id: string; postId: string | null }) => void;
};

export const isNotFound = (error: unknown): boolean => {
	if (!error) {
		return false;
	}
	const failure = toApiFailure(error);
	return failure.kind === 'problem' && failure.status === 404;
};

/** One account of the post, with what the action does to it. */
export const AccountLine = ({
	row,
	line,
}: {
	row: ScheduledPublicationRow;
	line: string;
}) => (
	<li className="flex min-h-12 flex-col justify-center border-b px-3 py-2 last:border-b-0">
		<p
			className="truncate text-sm font-medium"
			title={row.accountDisplayHandle ?? undefined}
		>
			{row.accountDisplayHandle ?? '—'}
		</p>
		{line ? (
			<p className="truncate text-xs text-muted-foreground">{line}</p>
		) : null}
	</li>
);
