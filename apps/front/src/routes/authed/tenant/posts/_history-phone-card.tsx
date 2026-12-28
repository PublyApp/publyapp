import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import type { TenantPublicationRow } from '~/lib/query/tenant-publications';
import { cn } from '~/lib/utils';
import { formatInZone } from '~/utils/format-time';

import { PublicationStatusCell } from './_publication-status-cell';
import { ScheduledPublicationCustomized } from './_scheduled-publication-display';

type Translate = (key: string) => string;

/** A publication of the history as a phone card: the table's columns, with the
 * status cell (its failure text, "Mark as published" and "Try again" buttons)
 * as the card's last block. */
export const makeHistoryPhoneCard =
	({
		t,
		language,
		tenantId,
		canPublish,
	}: {
		t: Translate;
		language: string;
		tenantId: string | null;
		canPublish: boolean;
	}): ((row: TenantPublicationRow) => DataTablePhoneCard) =>
	(row) => {
		const muted = row.superseded && 'opacity-60';
		return {
			title: (
				<span
					className={cn('line-clamp-3 min-w-0 break-words', muted)}
					title={row.postExcerpt ?? undefined}
				>
					{row.postExcerpt ?? '\u2014'}
				</span>
			),
			figures: [
				{
					label: t('posts:history-account-label'),
					value: row.accountLabel ? (
						<>
							<span className={cn('max-w-full min-w-0 break-words', muted)}>
								{row.accountLabel}
							</span>
							<ScheduledPublicationCustomized customized={row.customized} />
						</>
					) : (
						'\u2014'
					),
				},
				{
					label: t('common:updated-at'),
					value: row.updatedAt
						? formatInZone(row.updatedAt, undefined, language)
						: '\u2014',
				},
			],
			extra:
				tenantId === null ? null : (
					<div>
						<p className="mb-1 text-xs text-muted-foreground">
							{t('posts:history-status-label')}
						</p>
						<PublicationStatusCell
							publication={row}
							tenantId={tenantId}
							canPublish={canPublish}
						/>
					</div>
				),
		};
	};
