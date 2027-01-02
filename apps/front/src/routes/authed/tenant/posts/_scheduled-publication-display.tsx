import { Badge as StatusBadge } from '@radandevist/radan-ui/badge';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '~/components/ui/badge';
import {
	accountProfileUrl,
	type FailureDetail,
	publicationFailurePresentation,
} from '~/lib/publishing/publication-failure';
import { publicationStatusPresentation } from '~/lib/publishing/publication-status';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';
import { formatInZone } from '~/utils/format-time';

import { PublicationFailureCauseText } from './_publication-failure-cause-text';
import { PrimaryActionLink } from './_publication-primary-action-link';

export type StatusRow = Pick<
	ScheduledPublicationRow,
	'status' | 'postStatus' | 'publishedCount' | 'destinationCount' | 'superseded'
>;

/** Some destinations of the post published and others did not: the post
 * status stays `failed` (owner decision, no partially-failed status) and the
 * counts carry the detail. */
const isMixedOutcome = (row: StatusRow): boolean =>
	row.postStatus === 'failed' &&
	row.publishedCount > 0 &&
	row.publishedCount < row.destinationCount;

/** "1/2 published" for a post whose destinations only partly published, else
 * null. Shared by the queue, the calendar and History so they read alike. */
export const useMixedOutcomeLabel = (row: StatusRow): string | null => {
	const { t } = useTranslation('posts');

	if (!isMixedOutcome(row)) {
		return null;
	}

	return t('posts:publish-status-failed-partial', {
		published: row.publishedCount,
		total: row.destinationCount,
	});
};

/** The text of a status pill: "Failed · 1/2 published" for a failed destination
 * of a partly published post, else the status label. One rule for the queue, the
 * calendar and History. */
export const useStatusPillLabel = (row: StatusRow): string | null => {
	const { t } = useTranslation('posts');
	const mixedLabel = useMixedOutcomeLabel(row);
	const presentation = publicationStatusPresentation(row.status);

	if (mixedLabel !== null && row.status === 'failed') {
		return mixedLabel;
	}

	return presentation && t(presentation.labelKey);
};

/** The mixed-outcome line under a non-failed destination's own pill. */
export const MixedOutcomeNote = ({ row }: { row: StatusRow }) => {
	const mixedLabel = useMixedOutcomeLabel(row);

	if (mixedLabel === null || row.status === 'failed') {
		return null;
	}

	return (
		<span
			className="text-xs whitespace-nowrap text-muted-foreground"
			data-testid="tenant-posts-mixed-status"
		>
			{mixedLabel}
		</span>
	);
};

/** A row's status pill. A replaced row (a newer publication took over its
 * post and account) reads "Replaced", never as a live status; a failed
 * destination of a post that partly published reads "Failed · 1/2
 * published" (a non-failed one gets that line under its own pill). */
export const ScheduledPublicationStatus = ({ row }: { row: StatusRow }) => {
	const { t } = useTranslation('posts');
	const presentation = publicationStatusPresentation(row.status);
	const pillLabel = useStatusPillLabel(row);

	if (row.superseded && row.status !== 'published') {
		return (
			<StatusBadge tone="neutral" data-testid="tenant-posts-superseded-label">
				{t('posts:publication-superseded')}
			</StatusBadge>
		);
	}

	return (
		<div className="flex flex-col items-start gap-1">
			<StatusBadge
				tone={presentation?.tone ?? 'neutral'}
				data-testid="tenant-posts-status-pill"
			>
				{pillLabel ?? '—'}
			</StatusBadge>
			<MixedOutcomeNote row={row} />
		</div>
	);
};

/** "Customized": this destination overrides part of the post's content. */
export const ScheduledPublicationCustomized = ({
	customized,
}: {
	customized: boolean;
}) => {
	const { t } = useTranslation('posts');

	if (!customized) {
		return null;
	}
	return (
		<Badge variant="outline" data-testid="tenant-posts-customized-badge">
			{t('posts:publication-customized')}
		</Badge>
	);
};

/** A replaced row is history: muted, with the "Replaced" label in its status. */
export const MutedWhenSuperseded = ({
	superseded,
	children,
}: {
	superseded: boolean;
	children: ReactNode;
}) => (
	<div
		className={superseded ? 'opacity-60' : undefined}
		data-superseded={superseded ? 'true' : undefined}
	>
		{children}
	</div>
);

/**
 * Renders the transparent-failure cause for a Failed/Paused scheduled row
 * (owner product rule: every failure surfaces a plain-words reason and, where
 * one exists, the next action). Failed rows show the verbatim sanitised cause;
 * Paused rows add the one action their category asks for. Rows
 * without a stored cause, or on any other status, render nothing — the entity
 * invariant clears LastError on every non-failure transition.
 */
export const ScheduledPublicationCause = ({
	status,
	cause,
	category,
	reason,
	detail,
	postId = null,
	accountLabel = null,
	accountProvider = null,
	superseded = false,
}: {
	status: string | null;
	cause: string | null;
	/** Failure category wire value; names the message when there is no cause. */
	category: string | null;
	/** Stable code of the sentence the failure carries, else null. */
	reason: string | null;
	/** Numbers the failure sentence needs, when it has any. */
	detail?: FailureDetail;
	/** The post the row belongs to, for the edit action. */
	postId?: string | null;
	/** The account handle, for the provider-profile action. */
	accountLabel?: string | null;
	/** The account's network, which decides how its handle is read. */
	accountProvider?: string | null;
	/** A replaced row is history: its old failure is not a live one. */
	superseded?: boolean;
}) => {
	if (superseded || (status !== 'failed' && status !== 'paused')) {
		return null;
	}

	const text = (
		<PublicationFailureCauseText
			status={status}
			category={category}
			reason={reason}
			cause={cause}
			detail={detail}
		/>
	);

	// The action is the one the failure category asks for, as on History (one mapping).
	const presentation =
		status === 'paused'
			? publicationFailurePresentation(status, category, true)
			: null;
	if (presentation !== null) {
		return (
			<p
				className="text-xs text-muted-foreground"
				data-testid="tenant-posts-publication-cause"
			>
				<span>{text}</span>{' '}
				<PrimaryActionLink
					primaryAction={presentation.primaryAction}
					postId={postId}
					profileUrl={accountProfileUrl(accountLabel, accountProvider)}
				/>
			</p>
		);
	}

	return (
		<p
			className="text-xs text-muted-foreground"
			data-testid="tenant-posts-publication-cause"
		>
			{text}
		</p>
	);
};

export const ScheduledPublicationTime = ({
	row,
}: {
	row: ScheduledPublicationRow;
}) => {
	const { i18n } = useTranslation('posts');
	const language = i18n.resolvedLanguage ?? i18n.language;

	return (
		<div className="min-w-0">
			<time dateTime={row.scheduledAtUtc.toISOString()} className="block">
				{formatInZone(row.scheduledAtUtc, row.timeZone, language)}
			</time>
			<span className="block truncate text-xs text-muted-foreground">
				{row.timeZone ?? '—'}
			</span>
		</div>
	);
};
