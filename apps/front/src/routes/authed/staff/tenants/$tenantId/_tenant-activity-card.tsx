import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import type { TenantActivityRow } from '~/lib/query/staff-tenant-activity';
import { formatDateTime } from '~/utils/format-time';

/** What the table shows for a value an event does not have. */
const NO_VALUE = '-';

/** One event of the tenant activity as a phone card (the table's columns, in one place). */
export const makeTenantActivityCard =
	(
		t: (key: string) => string,
		locale: string,
	): ((row: TenantActivityRow) => DataTablePhoneCard) =>
	(row) => ({
		title: (
			<span className="font-mono text-[13px] break-all">
				{row.action || NO_VALUE}
			</span>
		),
		sub: <span className="font-mono break-all">{row.id}</span>,
		figures: [
			{
				label: t('common:user'),
				value: (
					<span>
						{row.userName || NO_VALUE}
						<br />
						<span className="text-xs text-muted-foreground">
							{row.userEmail || NO_VALUE}
						</span>
					</span>
				),
			},
			{
				label: t('common:target-id'),
				value: (
					<span className="font-mono text-xs">{row.targetId || NO_VALUE}</span>
				),
			},
			{
				label: t('common:ip-address'),
				value: (
					<span className="font-mono text-xs">{row.ipAddress || NO_VALUE}</span>
				),
			},
			{
				label: t('common:created-at'),
				value: formatDateTime(row.createdAt, locale),
			},
		],
	});
