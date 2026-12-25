import {
	IconAlertTriangle,
	IconFileSearch,
	IconKey,
	IconMask,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { isSensitiveHistoryAction } from '~/components/history/history-actions';
import { StatCard } from '~/components/ui/stat-card';

import type {
	AuditLogActionCountItem,
	AuditLogListCounts,
} from '@org/client-ts/models/index';

import { auditLogPeriodLabelKey } from './_audit-log-history-filters';
import type { AuditLogPeriod } from './_list-search-params';

/** The unknown-figure convention (§1.6): a stat the API cannot source is
 * « — », never a fabricated or page-local number. */
const DASH = '—';

/** The reference's card shell (§4.7): a 16px radius and a flat 1px ring. The
 * shared StatCard keeps the product's 14px chrome shadow for the pages the QA
 * lot owns; these four cards override it to the prototype's measured values. */
const CARD = 'rounded-[16px] shadow-[var(--publy-shadow-ring)]';

/** Sums the per-action counts of one action family; `null` while unknown. The
 * classification stays in `history-actions`, the single source the filter and
 * the pills already read. */
const sumActions = (
	rows: AuditLogActionCountItem[] | null | undefined,
	matches: (action: string) => boolean,
): number | null => {
	if (!rows) {
		return null;
	}
	let total = 0;
	for (const row of rows) {
		if (matches(row.action ?? '')) {
			total += row.count ?? 0;
		}
	}
	return total;
};

const auditWindowLabel = (
	period: AuditLogPeriod | 'custom' | undefined,
	t: (key: string) => string,
): string => {
	if (!period) {
		return t('stat-window-30-days');
	}
	if (period === 'custom') {
		return t('stat-window-selected');
	}
	return t(`common:${auditLogPeriodLabelKey(period)}`);
};

/**
 * The four audit figures (§4.7), all sourced from the find response's `counts`.
 * Impersonations and refused sign-ins name their window: the last 30 days, or
 * the page's period once one is chosen. « — » only while the API has not
 * answered.
 */
export const AuditLogStatCards = ({
	counts,
	period,
}: {
	counts: AuditLogListCounts | null | undefined;
	/** The page's period filter; `custom` for a typed date range. */
	period?: AuditLogPeriod | 'custom';
}) => {
	const { t } = useTranslation(['staff-audit-logs', 'common']);
	const windowRows = period ? counts?.byAction : counts?.last30DaysByAction;
	const windowLabel = auditWindowLabel(period, t);

	const sensitive = sumActions(counts?.byAction, isSensitiveHistoryAction);
	const impersonations = sumActions(windowRows, (action) =>
		action.startsWith('impersonation.'),
	);
	const refused = sumActions(
		windowRows,
		(action) => action === 'auth.login.failed',
	);

	return (
		<>
			<StatCard
				testId="audit-stat-today"
				className={CARD}
				label={t('stat-events-today')}
				icon={<IconFileSearch />}
				value={counts ? (counts.today ?? 0) : DASH}
				footer={
					counts
						? t('stat-events-today-window', { count: counts.last30Days ?? 0 })
						: DASH
				}
			/>
			<StatCard
				testId="audit-stat-sensitive"
				className={CARD}
				label={t('stat-sensitive')}
				icon={<IconAlertTriangle />}
				value={sensitive ?? DASH}
				footer={
					<span className="text-[var(--publy-chip-pending-text)]">
						{t('stat-sensitive-footer')}
					</span>
				}
			/>
			<StatCard
				testId="audit-stat-impersonations"
				className={CARD}
				label={t('stat-impersonations')}
				icon={<IconMask />}
				value={impersonations ?? DASH}
				footer={windowLabel}
			/>
			<StatCard
				testId="audit-stat-denied"
				className={CARD}
				label={t('stat-denied')}
				icon={<IconKey />}
				value={refused ?? DASH}
				footer={windowLabel}
			/>
		</>
	);
};
