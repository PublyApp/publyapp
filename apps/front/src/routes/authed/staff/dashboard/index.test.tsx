/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi, type Mock } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { getBrowserTimeZone } from '~/utils/format-time';

import type { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

type DashboardSearch = { period?: string; scope?: string };

type QueryMock = {
	isPending: boolean;
	isError: boolean;
	error: Error | null;
	data: Record<string, unknown> | undefined;
	refetch: Mock<() => Promise<void>>;
};

const mocks = vi.hoisted(() => ({
	countsQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	latestTenantsQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	pendingInvitationsQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	invitationOutcomesQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	auditQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	seriesQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	growthQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	previousSeriesQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	heatmapQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	membersSeriesQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	previousMembersSeriesQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	pendingSeriesQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	previousPendingSeriesQuery: {
		isPending: false,
		isError: false,
		error: null as Error | null,
		data: undefined as Record<string, unknown> | undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	search: {} as DashboardSearch,
	navigate:
		vi.fn<(options: { search: DashboardSearch; replace: boolean }) => void>(),
	shouldLogoutForFailure: vi.fn<typeof shouldLogoutForFailure>(() => false),
}));

const useStaffTenantsQuery = vi.hoisted(() =>
	vi.fn<(variables: { size?: number }) => QueryMock>(),
);
const useStaffInvitationsQuery = vi.hoisted(() =>
	vi.fn<(variables: { status?: string }) => QueryMock>(),
);
const useStaffAuditLogsQuery = vi.hoisted(() => vi.fn<() => QueryMock>());
const useStaffDashboardSeriesQuery = vi.hoisted(() =>
	vi.fn<
		(variables: {
			metric: string;
			startDate: string;
			endDate: string;
		}) => QueryMock
	>(),
);

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();

	return { ...actual, useStaffTenantsQuery };
});

vi.mock('~/lib/query/staff-invitations', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-invitations')>();

	return { ...actual, useStaffInvitationsQuery };
});

vi.mock('~/lib/query/staff-audit-logs', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-audit-logs')>();

	return { ...actual, useStaffAuditLogsQuery };
});

vi.mock('~/lib/query/staff-dashboard', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-dashboard')>();

	return {
		...actual,
		useStaffDashboardSeriesQuery,
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ invalidate: vi.fn<() => Promise<void>>() }),
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useSearch: () => mocks.search,
		useNavigate: () => mocks.navigate,
	}),
	Link: ({
		to,
		children,
		...props
	}: {
		to: string;
		children: React.ReactNode;
		[key: string]: unknown;
	}) => (
		<a href={to} {...props}>
			{children}
		</a>
	),
}));

const EN_LABELS: TestLabelMap = {
	'dashboard-kpi-active-tenants': 'Active organisations',
	'dashboard-kpi-members': 'Organisation members',
	'dashboard-kpi-audit-events': 'Audit events',
	'dashboard-kpi-pending-invitations': 'Pending invitations',
	'dashboard-card-pending-staff-invitations': 'Pending staff invitations',
	'dashboard-card-growth': 'Organisation growth',
	'dashboard-note-growth': 'Active organisations per day',
	'dashboard-note-growth-since': 'History recorded since {{date}}',
	'dashboard-empty-growth': 'No history in this period.',
	'dashboard-card-status': 'Organisations by status',
	'dashboard-note-status': 'Lifecycle status of every organisation',
	'dashboard-card-heatmap': 'Platform activity',
	'dashboard-heatmap-note-empty': 'Audit events per day',
	'dashboard-heatmap-note-weeks':
		'Audit events per day over the last {{count}} weeks',
	'dashboard-delta-vs-previous': 'vs {{period}}',
	'dashboard-kpi-no-previous': 'No data for the previous period',
	'dashboard-kpi-no-comparison': 'No comparison available',
	'dashboard-period-previous-30d': 'previous 30 days',
	'dashboard-card-invitation-outcomes': 'Invitation outcomes',
	'dashboard-note-invitation-outcomes':
		'All staff invitations, by final status',
	'dashboard-card-latest-tenants': 'Latest organisations',
	'dashboard-note-latest-tenants':
		'The five most recently created organisations.',
	'dashboard-note-pending-invitations':
		'Staff invitations sent but not accepted yet.',
	'dashboard-view-all': 'View all',
	'dashboard-view-chart': 'Chart',
	'dashboard-view-table': 'Table',
	'dashboard-col-date': 'Date',
	'dashboard-col-organisations': 'Organisations',
	'dashboard-chart-line': 'Line chart',
	'dashboard-col-status': 'Status',
	'dashboard-col-invitations': 'Invitations',
	'dashboard-col-share': 'Share',
	'dashboard-col-invited-email': 'Invited email',
	'dashboard-col-profile': 'Profile',
	'dashboard-col-invited-by': 'Invited by',
	'dashboard-col-expiry': 'Expiry',
	'dashboard-status-active': 'Active',
	'dashboard-status-pending': 'Pending',
	'dashboard-status-suspended': 'Suspended',
	'status-globally-suspended': 'Globally suspended',
	'dashboard-filter-period': 'Period',
	'dashboard-filter-organisations': 'Organisations',
	'dashboard-period-30d': 'Last 30 days',
	'dashboard-org-all': 'All organisations',
	'dashboard-invitations-sent': 'Sent',
	'dashboard-invitations-accepted': 'Accepted',
	'dashboard-invitations-expired': 'Expired',
	'dashboard-invitations-revoked': 'Revoked',
	'tenant-member-count': '{{count}} members',
	'dashboard-ghost-tag': 'No data yet',
	'dashboard-ghost-card-heatmap':
		'Each square will become one day of platform activity.',
	'dashboard-ghost-card-status':
		'The split of organisations by status will appear here.',
	'dashboard-ghost-card-invitation-outcomes':
		'What happens to invitations: accepted, expired or revoked.',
	'overview-empty-tenants': 'No organizations yet.',
	'overview-empty-invitations': 'No pending invitations right now.',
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

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import {
	addIsoDays,
	isoLocalDay,
	periodStart,
	todayIso,
} from './_dashboard-filters';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './index';

const Overview = routeComponent(Route);

const tenantCounts = {
	total: 38,
	active: 31,
	pending: 4,
	suspended: 3,
	members: 1284,
	pendingInvitations: 7,
};

/** The facets of the status-filtered tenants query: the whole-platform counts
 * must never come from here (B3). */
const suspendedTenantCounts = {
	total: 3,
	active: 0,
	pending: 0,
	suspended: 3,
	members: 40,
};

const outcomeCounts = {
	total: 24,
	pending: 5,
	accepted: 15,
	expired: 0,
	revoked: 4,
};

const withData = () => {
	mocks.countsQuery.data = {
		data: [],
		nextCursor: null,
		counts: tenantCounts,
	};
	mocks.latestTenantsQuery.data = {
		data: [
			{
				id: '0197b8f0-3333-7ccc-8ccc-cccccccccc01',
				name: 'Acme Corp',
				logoUrl: null,
				status: 'active',
				usersCount: 12,
				maxUsers: 25,
			},
		],
		nextCursor: null,
		counts: tenantCounts,
	};
	mocks.pendingInvitationsQuery.data = {
		data: [
			{
				id: '0197b8f0-3333-7ccc-8ccc-cccccccccc02',
				email: 'new-hire@example.com',
				roleName: 'Support',
				invitedByName: 'Ada Admin',
				expiresAt: new Date(Date.now() + 5 * 86_400_000),
			},
		],
		nextCursor: null,
		counts: { total: 5, pending: 5, accepted: 0, expired: 0, revoked: 0 },
	};
	mocks.invitationOutcomesQuery.data = {
		data: [],
		nextCursor: null,
		counts: outcomeCounts,
	};
	mocks.auditQuery.data = {
		data: [],
		nextCursor: null,
		totalCount: 4812,
		counts: { today: 0, last30Days: 0, byAction: [], byActor: [] },
	};
	const today = todayIso();
	const points = (days: number, value: number) =>
		Array.from({ length: days }, (_, index) => ({
			date: addIsoDays(today, -(days - 1 - index)),
			value,
		}));
	mocks.seriesQuery.data = { points: points(30, 160) };
	mocks.growthQuery.data = {
		points: points(30, 31),
		recordedSince: addIsoDays(today, -29),
	};
	mocks.previousSeriesQuery.data = { points: points(30, 148) };
	mocks.membersSeriesQuery.data = { points: points(30, 1280) };
	mocks.previousMembersSeriesQuery.data = { points: points(30, 1200) };
	mocks.pendingSeriesQuery.data = { points: points(30, 6) };
	mocks.previousPendingSeriesQuery.data = { points: points(30, 10) };
	mocks.heatmapQuery.data = { points: points(365, 12) };
};

const resetMocks = () => {
	for (const query of [
		mocks.countsQuery,
		mocks.latestTenantsQuery,
		mocks.pendingInvitationsQuery,
		mocks.invitationOutcomesQuery,
		mocks.auditQuery,
		mocks.seriesQuery,
		mocks.growthQuery,
		mocks.previousSeriesQuery,
		mocks.heatmapQuery,
		mocks.membersSeriesQuery,
		mocks.previousMembersSeriesQuery,
		mocks.pendingSeriesQuery,
		mocks.previousPendingSeriesQuery,
	] as QueryMock[]) {
		query.isPending = false;
		query.isError = false;
		query.error = null;
		query.data = undefined;
	}
	mocks.search = {};
	mocks.shouldLogoutForFailure.mockReturnValue(false);
	useStaffTenantsQuery.mockImplementation((variables: { size?: number }) =>
		variables.size === 5 ? mocks.latestTenantsQuery : mocks.countsQuery,
	);
	useStaffInvitationsQuery.mockImplementation(
		(variables: { status?: string }) =>
			variables.status === 'pending'
				? mocks.pendingInvitationsQuery
				: mocks.invitationOutcomesQuery,
	);
	useStaffAuditLogsQuery.mockImplementation(() => mocks.auditQuery);
	useStaffDashboardSeriesQuery.mockImplementation(
		(variables: { metric: string; startDate: string; endDate: string }) => {
			if (variables.metric === 'active_tenants') {
				return mocks.growthQuery;
			}
			const isCurrent = variables.endDate === todayIso();
			if (variables.metric === 'members' && isCurrent) {
				return mocks.membersSeriesQuery;
			}
			if (variables.metric === 'members') {
				return mocks.previousMembersSeriesQuery;
			}
			if (variables.metric === 'pending_invitations' && isCurrent) {
				return mocks.pendingSeriesQuery;
			}
			if (variables.metric === 'pending_invitations') {
				return mocks.previousPendingSeriesQuery;
			}
			if (variables.startDate <= addIsoDays(todayIso(), -300)) {
				return mocks.heatmapQuery;
			}
			if (variables.endDate !== todayIso()) {
				return mocks.previousSeriesQuery;
			}
			return mocks.seriesQuery;
		},
	);
};

resetMocks();

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	resetMocks();
});

describe('staff dashboard overview', () => {
	test('no sample-data chip: the screen reads the real API (#2339 fix6)', () => {
		withData();
		render(<Overview />);

		expect(screen.queryByTestId('staff-dashboard-sample-chip')).toBeNull();
	});

	test('renders the four KPIs from the API counts', () => {
		withData();
		render(<Overview />);

		expect(
			within(
				screen.getByTestId('staff-dashboard-kpi-active-tenants'),
			).getByText('31'),
		).toBeTruthy();
		expect(screen.getByText('1,284')).toBeTruthy();
		// The audit-events figure is the series total (30 × 160), the same
		// source the reports screen reads — never the audit list's 4,812.
		expect(screen.getByText('4,800')).toBeTruthy();
		// The organisation invitations of the tenants read (7), never the staff
		// invitations list's own pending count (5) (#2355).
		const pending = within(
			screen.getByTestId('staff-dashboard-kpi-pending-invitations'),
		);
		expect(pending.getByText('7')).toBeTruthy();
		expect(pending.queryByText('5')).toBeNull();
	});

	test('the staff-invitations list card is labelled apart from the KPI (#2355)', () => {
		withData();
		render(<Overview />);

		const list = screen.getByTestId('staff-dashboard-pending-invitations');
		expect(within(list).getByText('Pending staff invitations')).toBeTruthy();
	});

	test('the members and pending-invitations KPIs carry a delta and a sparkline from their series (#2355)', () => {
		withData();
		render(<Overview />);

		const members = screen.getByTestId('staff-dashboard-kpi-members');
		const membersDelta = within(members).getByTestId(
			'staff-dashboard-kpi-members-delta',
		);
		// The figure (1,284) comes from the tenants read; the series ends on
		// 1,280, so only the read can have drawn it. 1,280 against 1,200 is up.
		expect(within(members).getByText('1,284')).toBeTruthy();
		expect(
			members.querySelector('svg.kpi-spark:not(.ghost-svg)'),
		).not.toBeNull();
		expect(membersDelta.getAttribute('data-dir')).toBe('up');
		expect(within(members).getByText('vs previous 30 days')).toBeTruthy();

		const pending = screen.getByTestId(
			'staff-dashboard-kpi-pending-invitations',
		);
		expect(
			within(pending)
				.getByTestId('staff-dashboard-kpi-pending-invitations-delta')
				.getAttribute('data-dir'),
		).toBe('down');
	});

	test('no delta when the previous window is empty, and the figure stays (#2355)', () => {
		withData();
		mocks.previousMembersSeriesQuery.data = { points: [] };
		render(<Overview />);

		const members = screen.getByTestId('staff-dashboard-kpi-members');
		expect(
			within(members).queryByTestId('staff-dashboard-kpi-members-delta'),
		).toBeNull();
		expect(within(members).getByText('1,284')).toBeTruthy();
		// A successful previous read without a delta is a real 0: say so and
		// keep the curve of the current window.
		expect(
			within(members).getByText('No data for the previous period'),
		).toBeTruthy();
		expect(
			members.querySelector('svg.kpi-spark:not(.ghost-svg)'),
		).not.toBeNull();
	});

	test('a failed current series never claims the previous period has no data', () => {
		withData();
		mocks.membersSeriesQuery.isError = true;
		mocks.membersSeriesQuery.error = new Error('boom');
		mocks.membersSeriesQuery.data = undefined;
		render(<Overview />);

		const members = screen.getByTestId('staff-dashboard-kpi-members');
		expect(within(members).getByText('No comparison available')).toBeTruthy();
		expect(
			within(members).queryByText('No data for the previous period'),
		).toBeNull();
		expect(members.querySelector('svg.kpi-spark:not(.ghost-svg)')).toBeNull();
	});

	test('a loading current series claims nothing yet', () => {
		withData();
		mocks.membersSeriesQuery.isPending = true;
		mocks.membersSeriesQuery.data = undefined;
		render(<Overview />);

		const members = screen.getByTestId('staff-dashboard-kpi-members');
		expect(
			within(members).getByTestId('staff-dashboard-kpi-members-no-delta')
				.textContent,
		).toBe('');
	});

	test('the active-organisations card draws only the days the history covers', () => {
		withData();
		const today = todayIso();
		mocks.growthQuery.data = {
			points: Array.from({ length: 30 }, (_, index) => ({
				date: addIsoDays(today, -(29 - index)),
				// 0 before the history starts (unknown days), 31 after.
				value: index < 20 ? 0 : 31,
			})),
			recordedSince: addIsoDays(today, -9),
		};
		render(<Overview />);

		const card = screen.getByTestId('staff-dashboard-kpi-active-tenants');
		const path = card
			.querySelector('svg.kpi-spark:not(.ghost-svg) path')
			?.getAttribute('d');
		expect(path).toBeTruthy();
		// Ten known days, all at 31: a flat line, no cliff from a drawn 0.
		const line = [...(path ?? '').matchAll(/[ML][\d.]+ ([\d.]+)/g)]
			.map((match) => match[1])
			.slice(0, -2);
		expect(line).toHaveLength(10);
		expect(new Set(line).size).toBe(1);
		expect(within(card).getByText('No comparison available')).toBeTruthy();
	});

	test('the active-organisations card draws no curve from a single known day', () => {
		withData();
		const today = todayIso();
		mocks.growthQuery.data = {
			points: [{ date: today, value: 31 }],
			recordedSince: today,
		};
		render(<Overview />);

		const card = screen.getByTestId('staff-dashboard-kpi-active-tenants');
		expect(card.querySelector('svg.kpi-spark:not(.ghost-svg)')).toBeNull();
	});

	test('a failing series never hides the member figure (#2355)', () => {
		withData();
		mocks.previousMembersSeriesQuery.isError = true;
		mocks.previousMembersSeriesQuery.error = new Error('boom');
		mocks.previousMembersSeriesQuery.data = undefined;
		render(<Overview />);

		const members = screen.getByTestId('staff-dashboard-kpi-members');
		expect(within(members).getByText('1,284')).toBeTruthy();
	});

	test('the invitation outcomes come from the unfiltered query, not the pending-only one (B2)', () => {
		withData();
		render(<Overview />);

		// The pending-only response claims 5 sent and 0 accepted; the unfiltered
		// one says 24 sent / 15 accepted. The card must show the latter.
		const card = screen.getByTestId('staff-dashboard-invitation-outcomes');
		expect(within(card).getByText('24')).toBeTruthy();
		// « 15 · 62,5 % »: the figure and its share share one span.
		expect(within(card).getByText(/^15 ·/)).toBeTruthy();
		expect(useStaffInvitationsQuery).toHaveBeenCalledWith({ size: 1 });
	});

	test('the organisations filter never reaches the KPI counts or the status donut (B3)', () => {
		withData();
		mocks.search = { scope: 'suspended' };
		mocks.latestTenantsQuery.data = {
			data: [],
			nextCursor: null,
			counts: suspendedTenantCounts,
		};

		render(<Overview />);

		// The KPI stays whole-platform: « Actives » reads 31, never the
		// filtered query's 0.
		expect(
			within(
				screen.getByTestId('staff-dashboard-kpi-active-tenants'),
			).getByText('31'),
		).toBeTruthy();
		// The donut keeps its three real segments.
		const status = screen.getByTestId('staff-dashboard-status');
		expect(within(status).getByText('Active')).toBeTruthy();
		expect(within(status).getByText('31')).toBeTruthy();
		// Only the latest-organisations list follows the filter.
		expect(useStaffTenantsQuery).toHaveBeenCalledWith({ size: 1 });
		expect(useStaffTenantsQuery).toHaveBeenCalledWith({
			size: 5,
			sortId: 'created_at',
			sortOrder: 'desc',
			status: 'suspended',
		});
	});

	test('renders the six prototype cards with the segmented chart/table toggle', () => {
		withData();
		render(<Overview />);

		for (const label of [
			'Organisation growth',
			'Organisations by status',
			'Platform activity',
			'Invitation outcomes',
			'Latest organisations',
		]) {
			expect(screen.getByText(label)).toBeTruthy();
		}

		// The invitation-outcomes table is hidden until its « Table » is
		// pressed — the growth card has its own toggle, so scope the click.
		const invitationCard = screen.getByTestId(
			'staff-dashboard-invitation-outcomes',
		);
		expect(within(invitationCard).queryByText('Status')).toBeNull();
		fireEvent.click(
			within(invitationCard).getByRole('button', { name: 'Table' }),
		);
		expect(within(invitationCard).getByText('Status')).toBeTruthy();
		fireEvent.click(
			within(invitationCard).getByRole('button', { name: 'Chart' }),
		);
		expect(within(invitationCard).queryByText('Status')).toBeNull();
	});

	test('draws the real active-organisations curve, not the ghost (#2349)', () => {
		withData();
		render(<Overview />);

		const growth = screen.getByTestId('staff-dashboard-growth');
		expect(within(growth).queryByText('No data yet')).toBeNull();
		expect(
			within(growth).getByRole('img', { name: 'Line chart' }),
		).toBeTruthy();
		expect(useStaffDashboardSeriesQuery).toHaveBeenCalledWith({
			metric: 'active_tenants',
			startDate: periodStart('30d'),
			endDate: todayIso(),
			timeZone: getBrowserTimeZone(),
		});

		// The table twin is the same series, never a second query.
		fireEvent.click(within(growth).getByRole('button', { name: 'Table' }));
		expect(within(growth).getByText('Organisations')).toBeTruthy();
		// One row per day of the window, each carrying that day's count.
		expect(within(growth).getAllByText('31')).toHaveLength(30);
	});

	test('draws only the days the history covers, with the recorded-since note (#2349)', () => {
		withData();
		const today = todayIso();
		const days = Array.from({ length: 30 }, (_, index) => ({
			date: addIsoDays(today, -(29 - index)),
			value: 31,
		}));
		// History starts ten days ago: the twenty days before it are unknown,
		// not a measured 0, so the series drops them.
		mocks.growthQuery.data = {
			points: days,
			recordedSince: addIsoDays(today, -9),
		};
		render(<Overview />);

		const growth = screen.getByTestId('staff-dashboard-growth');
		expect(within(growth).getByText(/History recorded since/)).toBeTruthy();

		fireEvent.click(within(growth).getByRole('button', { name: 'Table' }));
		expect(within(growth).getAllByText('31')).toHaveLength(10);
	});

	test('shows the shared empty state when the window predates the history (#2349)', () => {
		withData();
		mocks.growthQuery.data = { points: [], recordedSince: todayIso() };
		render(<Overview />);

		expect(screen.getByTestId('staff-dashboard-growth-empty')).toBeTruthy();
	});

	test('draws the real heatmap and the audit-events delta from the series endpoint', () => {
		withData();
		render(<Overview />);

		const heatmap = screen.getByTestId('staff-dashboard-heatmap');
		expect(within(heatmap).queryByText('No data yet')).toBeNull();
		expect(
			heatmap.querySelector('[data-testid="staff-dashboard-heatmap-grid"]'),
		).not.toBeNull();
		expect(
			within(heatmap).getByText('Audit events per day over the last 53 weeks'),
		).toBeTruthy();

		const kpi = screen.getByTestId('staff-dashboard-kpi-audit-events');
		expect(
			within(kpi).getByTestId('staff-dashboard-kpi-audit-events-delta'),
		).toBeTruthy();
		expect(within(kpi).getByText('vs previous 30 days')).toBeTruthy();
	});

	test('the audit-events KPI and the audit-list facets read the same window (B MA-1)', () => {
		withData();
		render(<Overview />);

		expect(useStaffAuditLogsQuery).toHaveBeenCalledWith({
			size: 1,
			startDate: periodStart('30d'),
			endDate: todayIso(),
			timeZone: getBrowserTimeZone(),
		});
		const kpi = screen.getByTestId('staff-dashboard-kpi-audit-events');
		expect(within(kpi).getByText('4,800')).toBeTruthy();
		expect(within(kpi).queryByText('4,812')).toBeNull();
	});

	test('an empty series falls back to the audit list total, not a false 0', () => {
		withData();
		mocks.seriesQuery.data = { points: [] };
		render(<Overview />);

		const kpi = screen.getByTestId('staff-dashboard-kpi-audit-events');
		expect(within(kpi).getByText('4,812')).toBeTruthy();
		expect(within(kpi).queryByText('0')).toBeNull();
	});

	test('the audit KPI is gated on the series that sources its figure, not the audit list (#2339 fix9 ME-1)', () => {
		// The two endpoints are independent: the series answers 200 with its
		// 4,800 while /staff/audit-logs answers 500.
		withData();
		mocks.auditQuery.isError = true;
		mocks.auditQuery.error = new Error('500');
		mocks.auditQuery.data = undefined;
		render(<Overview />);

		const kpi = screen.getByTestId('staff-dashboard-kpi-audit-events');
		// The same figure the Rapports KPI shows …
		expect(within(kpi).getByText('4,800')).toBeTruthy();
		// … and never the unrelated audit-list error.
		expect(
			within(kpi).queryByTestId('staff-dashboard-kpi-audit-events-error'),
		).toBeNull();
	});

	test('a real zero KPI shows « 0 », never « — » nor the ghost footer', () => {
		withData();
		const counts = mocks.countsQuery.data;
		if (counts) {
			counts.counts = { ...tenantCounts, active: 0 };
		}
		render(<Overview />);

		// A real zero is a figure, never « — ».
		const card = screen.getByTestId('staff-dashboard-kpi-active-tenants');
		expect(within(card).getByText('0')).toBeTruthy();
		expect(within(card).queryByText('—')).toBeNull();
		expect(within(card).queryByText('No data yet')).toBeNull();
	});

	test('a KPI with a real figure never carries the ghost footer (BLOCKING 2)', () => {
		withData();
		render(<Overview />);

		const card = screen.getByTestId('staff-dashboard-kpi-active-tenants');
		expect(within(card).getByText('31')).toBeTruthy();
		expect(within(card).queryByText('No data yet')).toBeNull();
		// The ghost footer's 36 px stays, so the figure does not jump.
		expect(card.querySelector('.min-h-10')).toBeTruthy();
	});

	test('a failed KPI request shows the error state, never the ghost (B4)', () => {
		withData();
		mocks.countsQuery.isError = true;
		mocks.countsQuery.error = new Error('500');

		render(<Overview />);

		const card = screen.getByTestId('staff-dashboard-kpi-active-tenants');
		expect(
			within(card).getByTestId('staff-dashboard-kpi-active-tenants-error'),
		).toBeTruthy();
		expect(within(card).queryByText('No data yet')).toBeNull();
	});

	test('a pending KPI request shows the existing skeleton (B4)', () => {
		withData();
		mocks.countsQuery.isPending = true;
		mocks.countsQuery.data = undefined;

		render(<Overview />);

		expect(
			screen.getByTestId('staff-dashboard-kpi-active-tenants-skeleton'),
		).toBeTruthy();
		expect(screen.getByTestId('staff-dashboard-status-skeleton')).toBeTruthy();
	});

	test('an empty list is the existing empty state, never « — » (B6)', () => {
		withData();
		mocks.latestTenantsQuery.data = {
			data: [],
			nextCursor: null,
			counts: tenantCounts,
		};
		mocks.pendingInvitationsQuery.data = {
			data: [],
			nextCursor: null,
			counts: { total: 0, pending: 0, accepted: 0, expired: 0, revoked: 0 },
		};

		render(<Overview />);

		expect(
			screen.getByTestId('staff-dashboard-latest-tenants-empty'),
		).toBeTruthy();
		expect(screen.getByText('No organizations yet.')).toBeTruthy();
		expect(
			screen.getByTestId('staff-dashboard-pending-invitations-empty'),
		).toBeTruthy();
		expect(screen.getByText('No pending invitations right now.')).toBeTruthy();
	});

	test('a real empty platform still draws the status donut with its 0 (B6)', () => {
		withData();
		mocks.countsQuery.data = {
			data: [],
			nextCursor: null,
			counts: { total: 0, active: 0, pending: 0, suspended: 0, members: 0 },
		};

		render(<Overview />);

		const status = screen.getByTestId('staff-dashboard-status');
		expect(
			within(status).getByRole('img', { name: 'Organisations' }),
		).toBeTruthy();
		expect(within(status).queryByText('—')).toBeNull();
	});

	test('the period and scope filters drive the API through the URL (N4)', () => {
		withData();
		mocks.search = { period: '7d', scope: 'active' };
		const expectedStart = periodStart('7d');

		render(<Overview />);

		expect(useStaffAuditLogsQuery).toHaveBeenCalledWith({
			size: 1,
			startDate: expectedStart,
			endDate: todayIso(),
			timeZone: getBrowserTimeZone(),
		});
		expect(useStaffTenantsQuery).toHaveBeenCalledWith({
			size: 5,
			sortId: 'created_at',
			sortOrder: 'desc',
			status: 'active',
		});
	});

	test('a filter does not move the page', async () => {
		withData();
		vi.stubGlobal('innerWidth', 390);
		render(<Overview />);

		fireEvent.click(screen.getByRole('button', { name: 'Organisations' }));
		const sheet = await screen.findByRole('dialog');
		fireEvent.click(within(sheet).getAllByRole('button').at(-1)!);

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({ replace: true, resetScroll: false }),
		);
	});

	test('renders the latest tenants and pending invitations rows', () => {
		withData();
		render(<Overview />);

		expect(screen.getByText('Acme Corp')).toBeTruthy();
		expect(screen.getByText('12 members')).toBeTruthy();
		// The table and the stacked phone cards both render in jsdom.
		expect(screen.getAllByText('new-hire@example.com').length).toBeGreaterThan(
			0,
		);
		expect(screen.getAllByText('Ada Admin').length).toBeGreaterThan(0);

		const tenantsLink = screen.getByTestId(
			'staff-dashboard-latest-tenants-view-all',
		);
		expect(tenantsLink.getAttribute('href')).toBe('/staff/tenants');
		const invitationsLink = screen.getByTestId(
			'staff-dashboard-pending-invitations-view-all',
		);
		expect(invitationsLink.getAttribute('href')).toBe('/staff/invitations');
	});

	test('the invitation expiry day is the viewer-local day, never the UTC day (2339)', () => {
		withData();
		// 22:30 UTC is already the next day at UTC+14 (Pacific/Kiritimati), so
		// a UTC slice and the viewer's local day disagree on this row there.
		const expiry = new Date('2099-01-01T22:30:00Z');
		mocks.pendingInvitationsQuery.data = {
			data: [
				{
					id: '0197b8f0-3333-7ccc-8ccc-cccccccccc02',
					email: 'new-hire@example.com',
					roleName: 'Support',
					invitedByName: 'Ada Admin',
					expiresAt: expiry,
				},
			],
			nextCursor: null,
			counts: { total: 1, pending: 1, accepted: 0, expired: 0, revoked: 0 },
		};

		render(<Overview />);

		// The react-i18next mock above resolves the locale to « en ».
		const card = screen.getByTestId('staff-dashboard-pending-invitations');
		// The prototype prints the ISO day next to the relative one (#2339).
		expect(card.textContent).toContain(isoLocalDay(expiry));
	});

	test('an auth failure on any query logs out through the shared path', () => {
		withData();
		mocks.shouldLogoutForFailure.mockReturnValue(true);
		mocks.auditQuery.error = new Error('401');

		render(<Overview />);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});
});
