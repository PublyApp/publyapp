import { Badge } from '@radandevist/radan-ui/badge';
import { IconExternalLink } from '@tabler/icons-react';
import { createElement } from 'react';
import { useTranslation } from 'react-i18next';
import { PersonAvatar } from '~/components/ui/person-avatar';

import {
	historyCategoryTone,
	historyActionPhraseKey,
	historyCategory,
	historyCategoryIcon,
	historyCategoryLabelKey,
	isSensitiveHistoryAction,
} from './history-actions';
import { historyTimeLabel } from './history-date';
import type { HistoryEvent } from './history-types';

/** The unknown-value convention (§4.1 item 11): « — », never a blank cell. */
const DASH = '—';

/** The target reference, shortened to what fits one row; the title carries the
 * whole identifier. */
/**
 * One event line of the shared history (§5.1 « Par jour »): the actor's round
 * avatar, the sentence, the « Sensible » pill, the category pill, the IP, the
 * time, and « Ouvrir » on hover. Everything comes from the audit-log row; a
 * value the API does not carry is « — ».
 */
export const HistoryEventRow = ({
	event,
	locale,
	showOrganisation,
	onOpen,
}: {
	event: HistoryEvent;
	locale: string;
	showOrganisation: boolean;
	onOpen: (event: HistoryEvent) => void;
}) => {
	const { t, i18n } = useTranslation('common');
	const category = historyCategory(event.action);
	const phraseKey = historyActionPhraseKey(event.action);
	const targetKey = phraseKey !== null ? `${phraseKey}-target` : null;
	let phrase: string | null = null;
	if (phraseKey !== null && i18n.exists(phraseKey)) {
		phrase =
			event.targetName && targetKey !== null && i18n.exists(targetKey)
				? t(targetKey, { name: event.targetName })
				: t(phraseKey);
	}
	// An unknown-account attempt or a soft-deleted user has no real identity:
	// the API marks both with a synthetic name (never a real one), so show the
	// translated label and the neutral avatar.
	const isUnknownAccount = event.actorName === '(unknown)';
	const isDeletedUser = event.actorName === '(deleted user)';
	const isAnonymous = isUnknownAccount || isDeletedUser;
	let actor: string;
	if (isUnknownAccount) {
		actor = t('history-unknown-account');
	} else if (isDeletedUser) {
		actor = t('history-deleted-user');
	} else {
		actor = event.actorName ?? t('history-system');
	}
	const isSystem = event.actorName === null;

	return (
		<li
			data-history-event={event.id}
			className="group/row border-b text-sm last:border-b-0 hover:bg-card focus-within:bg-card"
		>
			{/* One button is the whole row: a tap anywhere opens the event. */}
			<button
				type="button"
				className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring/50"
				onClick={() => onOpen(event)}
			>
				{/* The shared history row keeps its 32 px avatar: the same row is
				   rendered on /staff/audit-logs, so a page-local measurement must
				   not shrink every feed (A-3). */}
				<PersonAvatar
					name={actor}
					system={isSystem || isAnonymous}
					size="sm"
					className="shrink-0"
				/>
				<span className="flex min-w-0 flex-1 flex-col gap-1 @xl:flex-row @xl:items-center @xl:gap-3">
					<span className="line-clamp-2 min-w-0 wrap-anywhere text-muted-foreground @xl:line-clamp-none @xl:block @xl:flex-1 @xl:truncate">
						<span className="font-medium text-foreground">{actor}</span>{' '}
						{phrase !== null ? (
							<span>{phrase}</span>
						) : (
							<span className="font-mono text-xs">{event.action ?? DASH}</span>
						)}
						{showOrganisation && event.organisationName ? (
							<span> · {event.organisationName}</span>
						) : null}
					</span>
					<span className="flex shrink-0 flex-wrap items-center gap-2">
						{isSensitiveHistoryAction(event.action) ? (
							<Badge tone="danger">{t('history-sensitive')}</Badge>
						) : null}
						<Badge tone={historyCategoryTone(category)}>
							{createElement(historyCategoryIcon(category), {
								'aria-hidden': true,
								// The badge sets a glyph on the text's middle line, 1 px lower than the row's own centring.
								className: '-translate-y-px',
							})}
							<span className="ml-1">
								{t(historyCategoryLabelKey(category))}
							</span>
						</Badge>
					</span>
				</span>
				<span className="hidden w-28 shrink-0 font-mono text-xs text-muted-foreground xl:inline">
					{event.ipAddress ?? DASH}
				</span>
				<time
					className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums"
					dateTime={event.at?.toISOString()}
				>
					{historyTimeLabel(event.at, locale)}
				</time>
				{/* Hover cue only: it takes no room on a phone, where the row is the target. */}
				<span
					aria-hidden="true"
					className="hidden h-7 shrink-0 items-center gap-1 rounded-[var(--publy-radius-medium-control)] border bg-background px-2.5 text-xs text-muted-foreground opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 @xl:inline-flex [&_svg]:size-3.5"
				>
					<IconExternalLink />
					{t('history-open')}
				</span>
			</button>
		</li>
	);
};
