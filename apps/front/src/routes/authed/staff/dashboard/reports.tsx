import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { historyCategory } from '~/components/history/history-actions';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffAuditLogsApi,
	useStaffAuditLogsQuery,
} from '~/lib/query/staff-audit-logs';
import {
	staffDashboardApi,
	useStaffDashboardSeriesQuery,
	useStaffDashboardTopOrganisationsQuery,
} from '~/lib/query/staff-dashboard';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import type { DonutSegment } from './_dashboard-charts';
import {
	dashboardWindow,
	parseDashboardPeriod,
	previousPeriod,
	type DashboardPeriod,
} from './_dashboard-filters';
import { seriesDelta, seriesTotal, toSeriesPoints } from './_dashboard-format';
import { ReportsFilters } from './_reports-filters';
import { ReportsKpis } from './_reports-kpis';
import { ReportsPrimaryCharts } from './_reports-primary-charts';
import { ReportsSecondaryCharts } from './_reports-secondary-charts';

/** The prototype's five « Répartition par type » buckets, in its order. */
const TYPE_BUCKETS = [
	{
		key: 'organisation',
		labelKey: 'dashboard-type-organisation',
		color: 'var(--publy-chart-seq-4)',
	},
	{
		key: 'auth',
		labelKey: 'dashboard-type-auth',
		color: 'var(--publy-chart-seq-3)',
	},
	{
		key: 'user',
		labelKey: 'dashboard-type-user',
		color: 'var(--publy-chart-seq-2)',
	},
	{
		key: 'invitation',
		labelKey: 'dashboard-type-invitation',
		color: 'var(--publy-chart-1)',
	},
	{
		key: 'other',
		labelKey: 'dashboard-type-other',
		color: 'var(--publy-chart-seq-1)',
	},
] as const;

/** The history's category → the report's five buckets. */
const typeBucket = (action: string): string => {
	const category = historyCategory(action);
	if (category === 'tenant') {
		return 'organisation';
	}
	if (category === 'auth') {
		return 'auth';
	}
	if (category === 'member') {
		return 'user';
	}
	if (category === 'invitation') {
		return 'invitation';
	}
	return 'other';
};

/** The report's URL state: the period is optional, so a bare link stays
 * valid. */
type ReportsSearch = { period?: DashboardPeriod };

/** The ten queries the report renders, declared once: the loader warms them
 * and the page reads the same variables. */
const dashboardReportsQueries = ({ search }: { search: ReportsSearch }) => {
	const period: DashboardPeriod = search.period ?? '30d';
	// The same window the overview's cards read (B MA-1).
	const current = dashboardWindow(period);
	const previous = previousPeriod(period);

	return {
		// The export button needs the viewer's rights: warmed so it never appears late.
		permissions: {
			options: staffPermissionsApi.effective,
			variables: undefined,
		},
		audit: {
			options: staffAuditLogsApi.logs,
			variables: { size: 1, ...current },
		},
		// `impersonation.started` is emitted by the impersonation service, so this
		// figure is real.
		impersonations: {
			options: staffAuditLogsApi.logs,
			variables: {
				size: 1,
				...current,
				actions: ['impersonation.started'],
			},
		},
		series: {
			options: staffDashboardApi.series,
			variables: { metric: 'audit_events' as const, ...current },
		},
		previousSeries: {
			options: staffDashboardApi.series,
			variables: { metric: 'audit_events' as const, ...previous },
		},
		signIns: {
			options: staffDashboardApi.series,
			variables: { metric: 'sign_ins' as const, ...current },
		},
		previousSignIns: {
			options: staffDashboardApi.series,
			variables: { metric: 'sign_ins' as const, ...previous },
		},
		failedSignIns: {
			options: staffDashboardApi.series,
			variables: { metric: 'failed_sign_ins' as const, ...current },
		},
		previousFailedSignIns: {
			options: staffDashboardApi.series,
			variables: { metric: 'failed_sign_ins' as const, ...previous },
		},
		topOrganisations: {
			options: staffDashboardApi.topOrganisations,
			variables: { ...current, size: 5 },
		},
	};
};

const Reports = () => {
	const { t, i18n } = useTranslation('common');
	const locale = i18n.language;
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const period: DashboardPeriod = search.period ?? '30d';
	const queries = dashboardReportsQueries({ search });
	const { startDate } = queries.audit.variables;
	const [shouldLogout, setShouldLogout] = useState(false);

	const auditQuery = useStaffAuditLogsQuery(queries.audit.variables);
	const impersonationsQuery = useStaffAuditLogsQuery(
		queries.impersonations.variables,
	);
	const seriesQuery = useStaffDashboardSeriesQuery(queries.series.variables);
	const previousSeriesQuery = useStaffDashboardSeriesQuery(
		queries.previousSeries.variables,
	);
	const signInsQuery = useStaffDashboardSeriesQuery(queries.signIns.variables);
	const previousSignInsQuery = useStaffDashboardSeriesQuery(
		queries.previousSignIns.variables,
	);
	const failedSignInsQuery = useStaffDashboardSeriesQuery(
		queries.failedSignIns.variables,
	);
	const previousFailedSignInsQuery = useStaffDashboardSeriesQuery(
		queries.previousFailedSignIns.variables,
	);
	const topOrganisationsQuery = useStaffDashboardTopOrganisationsQuery(
		queries.topOrganisations.variables,
	);

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	for (const queryError of [
		auditQuery.error,
		impersonationsQuery.error,
		seriesQuery.error,
		previousSeriesQuery.error,
		signInsQuery.error,
		previousSignInsQuery.error,
		failedSignInsQuery.error,
		previousFailedSignInsQuery.error,
		topOrganisationsQuery.error,
	]) {
		if (shouldLogoutForFailure(queryError)) {
			return <LogoutRedirect />;
		}
	}

	const currentTotal = seriesTotal(seriesQuery.data?.points);
	const previousTotal = seriesTotal(previousSeriesQuery.data?.points);
	// One « Événements d'audit » source for both screens: the series total,
	// falling back to the audit list's exact total when the series is empty.
	const auditEvents = currentTotal ?? auditQuery.data?.totalCount;
	const auditDelta = seriesDelta(currentTotal, previousTotal, locale);
	const signIns = seriesTotal(signInsQuery.data?.points);
	const signInsDelta = seriesDelta(
		signIns,
		seriesTotal(previousSignInsQuery.data?.points),
		locale,
	);
	const failedSignIns = seriesTotal(failedSignInsQuery.data?.points);
	const failedSignInsDelta = seriesDelta(
		failedSignIns,
		seriesTotal(previousFailedSignInsQuery.data?.points),
		locale,
	);

	const seriesPoints = toSeriesPoints(seriesQuery.data?.points, locale);
	const signInsPoints = toSeriesPoints(signInsQuery.data?.points, locale);
	const failedSignInsPoints = toSeriesPoints(
		failedSignInsQuery.data?.points,
		locale,
	);

	const byAction = auditQuery.data?.counts?.byAction ?? [];
	const bucketTotals = new Map<string, number>();
	for (const row of byAction) {
		if (!row.action) {
			continue;
		}
		const key = typeBucket(row.action);
		bucketTotals.set(key, (bucketTotals.get(key) ?? 0) + (row.count ?? 0));
	}
	let typeTotal = 0;
	for (const value of bucketTotals.values()) {
		typeTotal += value;
	}
	const typeSegments: DonutSegment[] = TYPE_BUCKETS.map((bucket) => ({
		label: t(bucket.labelKey),
		value: bucketTotals.get(bucket.key) ?? 0,
		color: bucket.color,
	})).filter((segment) => segment.value > 0);

	return (
		<div className="space-y-5" data-testid="staff-dashboard-reports-panel">
			<ReportsFilters
				period={period}
				startDate={startDate}
				onPeriodChange={(next) =>
					void navigate({
						search: { period: next },
						replace: true,
						resetScroll: false,
					})
				}
				onAuthFailure={() => setShouldLogout(true)}
			/>

			<ReportsKpis
				auditEvents={auditEvents}
				seriesQuery={seriesQuery}
				previousSeriesQuery={previousSeriesQuery}
				seriesPoints={seriesPoints}
				impersonationsQuery={impersonationsQuery}
				auditDelta={auditDelta}
				signIns={signIns}
				signInsQuery={signInsQuery}
				previousSignInsQuery={previousSignInsQuery}
				signInsPoints={signInsPoints}
				signInsDelta={signInsDelta}
				failedSignIns={failedSignIns}
				failedSignInsQuery={failedSignInsQuery}
				previousFailedSignInsQuery={previousFailedSignInsQuery}
				failedSignInsPoints={failedSignInsPoints}
				failedSignInsDelta={failedSignInsDelta}
				period={period}
				locale={locale}
			/>

			<ReportsPrimaryCharts
				seriesQuery={seriesQuery}
				seriesPoints={seriesPoints}
				auditEvents={auditEvents}
				auditDelta={auditDelta}
				auditQuery={auditQuery}
				typeSegments={typeSegments}
				typeTotal={typeTotal}
				locale={locale}
			/>

			<ReportsSecondaryCharts
				period={period}
				signInsQuery={signInsQuery}
				signIns={signIns}
				signInsDelta={signInsDelta}
				signInsPoints={signInsPoints}
				topOrganisationsQuery={topOrganisationsQuery}
				locale={locale}
			/>
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/dashboard/reports')(
	{
		validateSearch: (search: Record<string, unknown>): ReportsSearch => ({
			period: parseDashboardPeriod(search.period),
		}),
		staticData: {
			crumbs: () => [
				{ kind: 'label', labelKey: 'nav-dashboard', to: '/staff/dashboard' },
				{ kind: 'label', labelKey: 'nav-dashboard-reports' },
			],
		},
		loaderDeps: ({ search }) => search,
		loader: ({ context, deps }) => {
			preloadRouteQueries(
				context.queryClient,
				dashboardReportsQueries({ search: deps }),
			);
		},
		component: Reports,
	},
);
