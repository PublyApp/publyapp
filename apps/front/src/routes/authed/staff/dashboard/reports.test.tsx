/**
 * @vitest-environment jsdom
 */
import type { UseQueryResult } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi, type Mock } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import type {
	useExportStaffAuditLogsMutation,
	StaffAuditLogsQueryVariables,
} from '~/lib/query/staff-audit-logs';
import type { StaffDashboardSeriesVariables } from '~/lib/query/staff-dashboard';
import type { StaffDashboardTopOrganisationsVariables } from '~/lib/query/staff-dashboard';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import type { downloadFile } from '~/utils/download-file';
import { getBrowserTimeZone } from '~/utils/format-time';

type ReportSearch = { period?: string };

type AuditQuery = {
	isPending: boolean;
	isError: boolean;
	error: Error | null;
	data: Record<string, unknown> | undefined;
	refetch: Mock<UseQueryResult['refetch']>;
};

const mocks = vi.hoisted(() => ({
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
	audit: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	impersonations: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	series: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	previousSeries: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	signIns: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	previousSignIns: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	failedSignIns: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	previousFailedSignIns: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	topOrganisations: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<UseQueryResult['refetch']>(),
	},
	exportMutation: {
		isPending: false,
		mutateAsync:
			vi.fn<
				ReturnType<typeof useExportStaffAuditLogsMutation>['mutateAsync']
			>(),
	},
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
	downloadFile: vi.fn<typeof downloadFile>(),
	toastSuccess: vi.fn<typeof toastLocalMutationResult.success>(),
	search: {} as ReportSearch,
	navigate: vi.fn<(options: { to: string }) => void>(),
}));

const useStaffAuditLogsQuery = vi.hoisted(() =>
	vi.fn<
		(
			variables: StaffAuditLogsQueryVariables,
			options?: { enabled?: boolean },
		) => Record<string, unknown>
	>(),
);
const useStaffDashboardSeriesQuery = vi.hoisted(() =>
	vi.fn<
		(
			variables: StaffDashboardSeriesVariables,
			options?: { enabled?: boolean },
		) => Record<string, unknown>
	>(),
);
const useStaffDashboardTopOrganisationsQuery = vi.hoisted(() =>
	vi.fn<
		(
			variables: StaffDashboardTopOrganisationsVariables,
			options?: { enabled?: boolean },
		) => Record<string, unknown>
	>(),
);

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS[mocks.viewer]),
			isReady: true,
			isFailed: false,
			error: null,
			retry: () => undefined,
		}),
	};
});

vi.mock('~/lib/query/staff-audit-logs', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-audit-logs')>();

	return {
		...actual,
		useStaffAuditLogsQuery,
		useExportStaffAuditLogsMutation: vi.fn<
			() => Pick<
				ReturnType<typeof useExportStaffAuditLogsMutation>,
				'isPending' | 'mutateAsync'
			>
		>(() => mocks.exportMutation),
	};
});

vi.mock('~/lib/query/staff-dashboard', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-dashboard')>();

	return {
		...actual,
		useStaffDashboardSeriesQuery,
		useStaffDashboardTopOrganisationsQuery,
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: () => '2026-08-31',
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi
		.fn<typeof displayLocalMutationFailure>()
		.mockResolvedValue(undefined),
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: vi.fn<typeof toastLocalMutationResult.error>(),
		warning: vi.fn<typeof toastLocalMutationResult.warning>(),
	},
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => undefined,
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useSearch: () => mocks.search,
		useNavigate: () => mocks.navigate,
	}),
}));

const EN_LABELS: TestLabelMap = {
	'dashboard-kpi-audit-events': 'Audit events',
	'dashboard-kpi-signins': 'Sign-ins',
	'dashboard-kpi-failed-signins': 'Failed sign-ins',
	'dashboard-kpi-impersonations': 'Impersonation sessions',
	'dashboard-card-audit-events-per-day': 'Audit events per day',
	'dashboard-card-type-share': 'Breakdown by type',
	'dashboard-card-signins-per-day': 'Sign-ins per day',
	'dashboard-card-top-orgs': 'Most active organisations',
	'dashboard-note-events-per-day': 'Audit events per day',
	'dashboard-note-signins': 'Successful sign-ins',
	'dashboard-note-top-orgs': 'Audit events attributed to each organisation',
	'dashboard-empty-top-orgs': 'No activity in this period.',
	'dashboard-col-events': 'Events',
	'dashboard-col-date': 'Date',
	'dashboard-type-organisation': 'Organisation',
	'dashboard-type-auth': 'Authentication',
	'dashboard-type-user': 'User',
	'dashboard-type-invitation': 'Invitation',
	'dashboard-type-other': 'Other',
	'dashboard-view-chart': 'Chart',
	'dashboard-view-table': 'Table',
	'dashboard-note-type-share': 'Every event in the period, grouped by domain',
	'dashboard-col-type': 'Type',
	'dashboard-col-share': 'Share',
	'dashboard-export': 'Export',
	close: 'Fermer',
	'dashboard-export-format': 'Export format',
	'dashboard-export-csv-hint': 'Spreadsheet',
	'dashboard-export-json-hint': 'Raw data',
	'dashboard-export-complete': 'Export complete · {{file}}',
	'dashboard-filter-report-period': 'Report period',
	'dashboard-period-30d': 'Last 30 days',
	'dashboard-period-7d': 'Last 7 days',
	'dashboard-period-previous-30d': 'previous 30 days',
	'dashboard-delta-vs-previous': 'vs {{period}}',
	'dashboard-chart-column': 'Column chart',
	'dashboard-chart-line': 'Line chart',
	'export-failed': 'Export failed',
	'dashboard-ghost-tag': 'No data yet',
	'dashboard-ghost-card-events-per-day':
		'One bar per day: the volume of audit events.',
	'dashboard-ghost-card-top-orgs':
		'The most active organisations will be ranked here.',
	'dashboard-ghost-card-type-share':
		'The share of each event type will appear here.',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			let label = EN_LABELS[key] ?? key;
			if (options) {
				for (const [name, value] of Object.entries(options)) {
					label = label.replace(`{{${name}}}`, String(value));
				}
			}
			return label;
		},
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

import { stubWindowWidth } from '~/test-helpers/stub-window-width';

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { addIsoDays, periodStart, todayIso } from './_dashboard-filters';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './reports';

const Reports = routeComponent(Route);

const withData = () => {
	mocks.audit.data = {
		data: [],
		nextCursor: null,
		totalCount: 4812,
		counts: {
			today: 0,
			last30Days: 0,
			byAction: [
				{ action: 'tenant.updated', count: 1684 },
				{ action: 'auth.login.succeeded', count: 1215 },
			],
			byActor: [],
		},
	};
	mocks.impersonations.data = { data: [], nextCursor: null, totalCount: 12 };
	const today = todayIso();
	const points = (days: number, value: number) =>
		Array.from({ length: days }, (_, index) => ({
			date: addIsoDays(today, -(days - 1 - index)),
			value,
		}));
	mocks.series.data = { points: points(30, 160) };
	mocks.previousSeries.data = { points: points(30, 148) };
	mocks.signIns.data = { points: points(30, 12) };
	mocks.previousSignIns.data = { points: points(30, 10) };
	mocks.failedSignIns.data = { points: points(30, 2) };
	mocks.previousFailedSignIns.data = { points: points(30, 1) };
	mocks.topOrganisations.data = {
		startDate: '',
		endDate: '',
		items: [
			{ id: '1', name: 'Acme Corporation', count: 1284 },
			{ id: '2', name: 'TechStart Inc', count: 903 },
		],
	};
};

const resetMocks = () => {
	for (const query of [
		mocks.audit,
		mocks.impersonations,
		mocks.series,
		mocks.previousSeries,
		mocks.signIns,
		mocks.previousSignIns,
		mocks.failedSignIns,
		mocks.previousFailedSignIns,
		mocks.topOrganisations,
	] as AuditQuery[]) {
		query.isPending = false;
		query.isError = false;
		query.error = null;
		query.data = undefined;
	}
	mocks.exportMutation.isPending = false;
	mocks.shouldLogoutForFailure.mockReturnValue(false);
	mocks.search = {};
	useStaffAuditLogsQuery.mockImplementation(
		(variables: { actions?: string[] }) =>
			variables.actions?.[0] === 'impersonation.started'
				? mocks.impersonations
				: mocks.audit,
	);
	useStaffDashboardSeriesQuery.mockImplementation(
		(variables: { metric: string; endDate: string }) => {
			const previous = variables.endDate !== todayIso();
			if (variables.metric === 'sign_ins') {
				return previous ? mocks.previousSignIns : mocks.signIns;
			}
			if (variables.metric === 'failed_sign_ins') {
				return previous ? mocks.previousFailedSignIns : mocks.failedSignIns;
			}
			return previous ? mocks.previousSeries : mocks.series;
		},
	);
	useStaffDashboardTopOrganisationsQuery.mockImplementation(
		() => mocks.topOrganisations,
	);
};

resetMocks();

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	mocks.viewer = 'full';
	vi.clearAllMocks();
	resetMocks();
});

describe('staff dashboard reports', () => {
	test('no sample-data chip: the screen reads the real API (#2339 fix6)', () => {
		withData();
		render(<Reports />);

		expect(screen.queryByTestId('staff-dashboard-sample-chip')).toBeNull();
	});

	test('renders the four served KPIs from their period-scoped series', () => {
		withData();
		render(<Reports />);

		for (const [testId, figure] of [
			['staff-dashboard-kpi-report-events', '4,800'],
			['staff-dashboard-kpi-signins', '360'],
			['staff-dashboard-kpi-failed-signins', '60'],
			['staff-dashboard-kpi-impersonations', '12'],
		]) {
			const card = screen.getByTestId(testId);
			expect(within(card).getByText(figure)).toBeTruthy();
			// A served figure is not a ghost: no « No data yet » footer.
			expect(within(card).queryByText('No data yet')).toBeNull();
		}
	});

	test('the delta names the previous window, not the current one (B ME-1)', () => {
		withData();
		render(<Reports />);

		const kpi = screen.getByTestId('staff-dashboard-kpi-report-events');
		expect(within(kpi).getByText('vs previous 30 days')).toBeTruthy();
		expect(within(kpi).queryByText('Last 30 days')).toBeNull();
	});

	test('an empty series falls back to the audit list total, not a false 0', () => {
		withData();
		mocks.series.data = { points: [] };
		render(<Reports />);

		const kpi = screen.getByTestId('staff-dashboard-kpi-report-events');
		expect(within(kpi).getByText('4,812')).toBeTruthy();
		expect(within(kpi).queryByText('0')).toBeNull();
	});

	test('the hero is the unknown « — », never a false 0, when no query can source it (#2339 fix9 MI-5)', () => {
		// Empty series AND a failed audit list: the figure is unknown on both
		// halves of the card, so the hero shows the KPI's own unknown value.
		withData();
		mocks.series.data = { points: [] };
		mocks.audit.isError = true;
		mocks.audit.error = new Error('500');
		mocks.audit.data = undefined;
		render(<Reports />);

		const card = screen.getByTestId('staff-dashboard-events-per-day');
		const hero = card.querySelector('.pt-3\\.5 p');
		expect(hero?.textContent).toBe('—');
		expect(hero?.querySelector('.text-muted-foreground')).toBeTruthy();
		const kpi = screen.getByTestId('staff-dashboard-kpi-report-events');
		expect(within(kpi).getByText('—')).toBeTruthy();
	});

	test('the sign-in KPIs read their own series with a delta and a sparkline (B1)', () => {
		withData();
		render(<Reports />);

		const signIns = screen.getByTestId('staff-dashboard-kpi-signins');
		expect(within(signIns).getByText('360')).toBeTruthy();
		expect(
			within(signIns).getByTestId('staff-dashboard-kpi-signins-delta')
				.textContent,
		).toBe('+20%');
		expect(within(signIns).queryByText('No data yet')).toBeNull();

		const failed = screen.getByTestId('staff-dashboard-kpi-failed-signins');
		expect(within(failed).getByText('60')).toBeTruthy();
		expect(
			within(failed).getByTestId('staff-dashboard-kpi-failed-signins-delta')
				.textContent,
		).toBe('+100%');
		expect(within(failed).queryByText('No data yet')).toBeNull();

		const startDate = periodStart('30d');
		expect(useStaffDashboardSeriesQuery).toHaveBeenCalledWith({
			metric: 'sign_ins',
			startDate,
			endDate: todayIso(),
			timeZone: getBrowserTimeZone(),
		});
		expect(useStaffDashboardSeriesQuery).toHaveBeenCalledWith({
			metric: 'failed_sign_ins',
			startDate,
			endDate: todayIso(),
			timeZone: getBrowserTimeZone(),
		});
	});

	test('the type breakdown renders the byAction facet as a stacked bar and its table', () => {
		withData();
		render(<Reports />);

		const card = screen.getByTestId('staff-dashboard-type-share');
		expect(within(card).queryByText('No data yet')).toBeNull();
		expect(within(card).getByText('Organisation')).toBeTruthy();
		expect(within(card).getByText('Authentication')).toBeTruthy();
		expect(within(card).getByText('1,684')).toBeTruthy();
		expect(within(card).getByText('1,215')).toBeTruthy();
	});

	test('draws the real events, sign-ins and top-organisations series', () => {
		withData();
		render(<Reports />);

		const events = screen.getByTestId('staff-dashboard-events-per-day');
		expect(within(events).queryByText('No data yet')).toBeNull();
		expect(
			within(events).getByRole('img', { name: 'Column chart' }),
		).toBeTruthy();
		expect(within(events).getByRole('button', { name: 'Table' })).toBeTruthy();

		const top = screen.getByTestId('staff-dashboard-top-orgs');
		expect(within(top).queryByText('No data yet')).toBeNull();
		expect(within(top).getByText('Acme Corporation')).toBeTruthy();
		expect(within(top).getByText('1,284')).toBeTruthy();

		const signins = screen.getByTestId('staff-dashboard-signins-per-day');
		expect(within(signins).queryByText('No data yet')).toBeNull();
		expect(
			within(signins).getByRole('img', { name: 'Line chart' }),
		).toBeTruthy();
		expect(within(signins).getByText('360')).toBeTruthy();
		// The chart hero shows the total AND its delta, exactly like the
		// events chart on the same screen.
		expect(within(signins).getByText('+20%')).toBeTruthy();
	});

	test('a served but empty period is an empty state, never the ghost (#2339 fix9 ME-2)', () => {
		// The endpoint answers 200 with `items: []` (a quiet week): the data
		// IS served, so the card must not claim the API has none yet.
		withData();
		mocks.topOrganisations.data = {
			startDate: '',
			endDate: '',
			items: [],
		};
		render(<Reports />);

		const card = screen.getByTestId('staff-dashboard-top-orgs');
		expect(screen.getByTestId('staff-dashboard-top-orgs-empty')).toBeTruthy();
		expect(screen.getByText('No activity in this period.')).toBeTruthy();
		expect(within(card).queryByText('No data yet')).toBeNull();
		expect(
			within(card).queryByText(
				'The most active organisations will be ranked here.',
			),
		).toBeNull();
	});

	test('a failed sign-ins query shows the error state, never a ghost (N3)', () => {
		withData();
		mocks.signIns.isError = true;
		mocks.signIns.error = new Error('500');
		mocks.signIns.data = undefined;
		render(<Reports />);

		expect(
			screen.getByTestId('staff-dashboard-kpi-signins-error'),
		).toBeTruthy();
		expect(
			within(screen.getByTestId('staff-dashboard-signins-per-day')).queryByText(
				'No data yet',
			),
		).toBeNull();
	});

	test('a failed events query shows the error state, never the ghost (B4)', () => {
		withData();
		mocks.series.isError = true;
		mocks.series.error = new Error('500');
		render(<Reports />);

		expect(
			screen.getByTestId('staff-dashboard-kpi-report-events-error'),
		).toBeTruthy();
		expect(
			within(screen.getByTestId('staff-dashboard-events-per-day')).queryByText(
				'No data yet',
			),
		).toBeNull();
	});

	test('a pending events query shows the existing skeleton (B4)', () => {
		withData();
		mocks.series.isPending = true;
		mocks.series.data = undefined;
		render(<Reports />);

		expect(
			screen.getByTestId('staff-dashboard-kpi-report-events-skeleton'),
		).toBeTruthy();
	});

	test('the report period drives the API through the URL (N4)', () => {
		withData();
		mocks.search = { period: '7d' };
		const expectedStart = periodStart('7d');
		render(<Reports />);

		expect(useStaffAuditLogsQuery).toHaveBeenCalledWith({
			size: 1,
			startDate: expectedStart,
			endDate: todayIso(),
			timeZone: getBrowserTimeZone(),
		});
		expect(useStaffAuditLogsQuery).toHaveBeenCalledWith({
			size: 1,
			startDate: expectedStart,
			endDate: todayIso(),
			timeZone: getBrowserTimeZone(),
			actions: ['impersonation.started'],
		});
	});

	test('a new period does not move the page', async () => {
		withData();
		vi.stubGlobal('innerWidth', 390);
		render(<Reports />);

		fireEvent.click(screen.getByRole('button', { name: 'Report period' }));
		const sheet = await screen.findByRole('dialog');
		fireEvent.click(within(sheet).getAllByRole('button').at(-1)!);

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({ replace: true, resetScroll: false }),
		);
	});

	test('a viewer who may not export the audit logs is not offered the export', () => {
		mocks.viewer = 'readOnly';
		withData();
		render(<Reports />);
		expect(screen.queryByTestId('staff-dashboard-export-trigger')).toBeNull();
	});

	test('on a phone the export sheet has a title, the two formats and a translated close button', async () => {
		// The press reads the width of the window: a phone opens the sheet.
		stubWindowWidth(390);
		withData();
		render(<Reports />);

		fireEvent.click(screen.getByTestId('staff-dashboard-export-trigger'));

		const sheet = await screen.findByRole('dialog');
		expect(within(sheet).getByRole('heading', { name: 'Export' })).toBeTruthy();
		expect(within(sheet).getByText('Export format')).toBeTruthy();
		expect(
			within(sheet).getByTestId('staff-dashboard-export-csv'),
		).toBeTruthy();
		expect(
			within(sheet).getByTestId('staff-dashboard-export-json'),
		).toBeTruthy();
		expect(within(sheet).getByRole('button', { name: 'Fermer' })).toBeTruthy();
		expect(within(sheet).queryByRole('button', { name: 'Close' })).toBeNull();
	});

	test('opens the export dropdown with the two formats and exports the chosen one', async () => {
		withData();
		mocks.exportMutation.mutateAsync.mockResolvedValue(new ArrayBuffer(8));
		render(<Reports />);

		const trigger = screen.getAllByTestId('staff-dashboard-export-trigger')[0]!;
		fireEvent.click(trigger);

		const csv = await screen.findByRole('menuitem', { name: /CSV/ });
		expect(screen.getByText('Export format')).toBeTruthy();
		expect(screen.getByRole('menuitem', { name: /JSON/ })).toBeTruthy();

		fireEvent.click(csv);

		await waitFor(() => {
			expect(mocks.exportMutation.mutateAsync).toHaveBeenCalledWith({
				format: 'csv',
				startDate: expect.any(String),
				language: 'en',
			});
			expect(mocks.downloadFile).toHaveBeenCalledWith({
				data: expect.any(ArrayBuffer),
				fileName: 'audit-logs-2026-08-31.csv',
				mimeType: 'text/csv',
			});
			expect(mocks.toastSuccess).toHaveBeenCalledWith(
				'Export complete · audit-logs-2026-08-31.csv',
			);
		});
	});

	test('keeps the export label, sets aria-busy and disables the export while it runs', () => {
		withData();
		mocks.exportMutation.isPending = true;

		render(<Reports />);

		const trigger = screen.getAllByTestId(
			'staff-dashboard-export-trigger',
		)[0] as HTMLButtonElement;
		expect(trigger.disabled).toBe(true);
		expect(trigger.getAttribute('aria-busy')).toBe('true');
		expect(trigger.textContent).toContain('Export');
	});

	test('an auth failure on any query logs out through the shared path', () => {
		withData();
		mocks.shouldLogoutForFailure.mockReturnValue(true);
		mocks.impersonations.error = new Error('401');

		render(<Reports />);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});
});
