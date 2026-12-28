import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import type { TenantPublicationRow } from '~/lib/query/tenant-publications';
import { cn } from '~/lib/utils';
import { formatInZone } from '~/utils/format-time';

import { PublicationStatusCell } from './_publication-status-cell';
import { ScheduledPublicationCustomized } from './_scheduled-publication-display';

/** One publication of the history as a phone card: the table's columns, the
 * status cell (its failure text, "Mark as published" and "Try again") as the
 * last block. One post sent to three accounts is three cards. */
export const makeHistoryPhoneCard =
	({
		t,
		language,
		tenantId,
		canPublish,
	}: {
		t: (key: string) => string;
		language: string;
		tenantId: string | null;
		canPublish: boolean;
	}): ((row: TenantPublicationRow) => DataTablePhoneCard) =>
	(row) => {
		const muted = row.superseded && 'opacity-60';
		return {
			title: (
				<span
					className={cn('line-clamp-3', muted)}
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
							<span className={cn('max-w-full min-w-0', muted)}>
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
					value: (
						<span className={cn(muted)}>
							{row.updatedAt
								? formatInZone(row.updatedAt, undefined, language)
								: '\u2014'}
						</span>
					),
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
