/**
 * @vitest-environment jsdom
 */
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
	StaffTenantDetails,
	toStaffTenantDetails,
	toStaffTenantUsage,
	useStaffTenantDetailsQuery,
	useStaffTenantUsageQuery,
} from '~/lib/query/staff-tenants';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

const mocks = vi.hoisted(() => ({
	toStaffTenantDetails: vi.fn<typeof toStaffTenantDetails>(),
	useStaffTenantDetailsQuery: vi.fn<typeof useStaffTenantDetailsQuery>(),
	toStaffTenantUsage: vi.fn<typeof toStaffTenantUsage>(),
	useStaffTenantUsageQuery: vi.fn<typeof useStaffTenantUsageQuery>(),
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useParams: () => ({
			tenantId: '11111111-1111-1111-1111-111111111111',
		}),
	}),
	Link: ({
		children,
		to,
		params,
		...props
	}: {
		children: ReactNode;
		to: string;
		params?: Record<string, string>;
	}) => {
		let href = to;

		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}

		return createElement('a', { href, ...props }, children);
	},
}));

const TRANSLATIONS: TestLabelMap = {
	'back-to-staff-tenants': 'Back to staff tenants',
	edit: 'Edit',
	unknown: 'Unknown',
	'tenant-member-count': '{{count}} members',
	'tenant-owner-count': '{{count}} owners',
	'since-date': 'Since {{date}}',
	basics: 'Basics',
	roles: 'Roles',
	invitations: 'Invitations',
	users: 'Users',
	usage: 'Usage',
	projects: 'Projects',
	'scheduled-publications': 'Scheduled publications',
	'usage-as-of': 'Computed {{datetime}}',
	'usage-last-activity': 'Last activity',
	'usage-users-active-of-total': '{{active}} of {{total}} members',
	'usage-no-activity-yet': 'No activity recorded yet',
	'error-500-code': '500',
	'tenant-details-error-title': 'This tenant could not be loaded',
	'tenant-response-incomplete': 'Incomplete response.',
	'loading-tenant': 'Loading tenant…',
	'status-active': 'Active',
	'status-suspended': 'Suspended',
	'status-pending': 'Pending',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			let text = TRANSLATIONS[key] ?? key;
			if (!options) {
				return text;
			}

			for (const [optionKey, value] of Object.entries(options)) {
				text = text.replaceAll(`{{${optionKey}}}`, String(value));
			}
			return text;
		},
		i18n: {
			language: 'en',
		},
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="forbidden-view">forbidden</div>,
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		// The route's query spec reads the factory object; this suite never runs
		// the loader, so the stub stays inert.
		staffTenantsApi: {
			...actual.staffTenantsApi,
			detail: {
				getKey: () => ['staff', 'staff-tenants', 'detail'],
				fetcher: () => Promise.resolve({}),
			},
			usage: {
				getKey: () => ['staff', 'staff-tenants', 'usage'],
				fetcher: () => Promise.resolve({}),
			},
		},
		selectStaffTenantCrumbName: () => undefined,
		staffTenantCrumbQuery: () => ({}),
		toStaffTenantDetails: mocks.toStaffTenantDetails,
		useStaffTenantDetailsQuery: mocks.useStaffTenantDetailsQuery,
		toStaffTenantUsage: mocks.toStaffTenantUsage,
		useStaffTenantUsageQuery: mocks.useStaffTenantUsageQuery,
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: vi.fn<(failure: unknown) => boolean>(() => false),
}));

import { buildQueryResult } from '~/test-helpers/build-query-result';

import { Route } from './usage';

const TENANT: StaffTenantDetails = {
	id: '11111111-1111-1111-1111-111111111111',
	name: 'Acme Corporation',
	code: 'ACME',
	status: 'Active',
	usersCount: 12,
	maxUsers: 50,
	ownersCount: 4,
	pendingInvitationsCount: 0,
	expiringSoonInvitationsCount: 0,
	rolesCount: 0,
	logoUrl: null,
	legalName: null,
	description: null,
	websiteUrl: null,
	billingEmail: null,
	supportEmail: null,
	defaultLocale: null,
	timezone: null,
	notes: null,
	lastActivityAt: null,
	createdAt: new Date('2026-07-01T09:00:00Z'),
	updatedAt: null,
};

const USAGE = {
	tenantId: '11111111-1111-1111-1111-111111111111',
	usersActive: 9,
	usersTotal: 12,
	projectsCount: 7,
	scheduledPublicationsCount: 3,
	lastActivityAt: new Date('2026-08-20T10:00:00Z'),
	computedAt: new Date('2026-08-26T09:30:00Z'),
};

import { renderRouteComponent } from '~/__tests__/support/render-route';

describe('staff tenant usage route', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>(
				buildQueryResult({
					data: { tenantId: TENANT.id },
				}),
			),
		);
		mocks.toStaffTenantDetails.mockReturnValue(TENANT);
		mocks.useStaffTenantUsageQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsageQuery>(
				buildQueryResult({
					data: { tenantId: TENANT.id },
				}),
			),
		);
		mocks.toStaffTenantUsage.mockReturnValue(USAGE);
	});

	afterEach(() => {
		cleanup();
	});

	test('renders the usage stat cards and the computed-at freshness line (#168 trap 3)', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-usage-page')).toBeTruthy();

		const membersCard = screen.getByTestId('tenant-stat-usage-members');
		expect(membersCard.textContent).toContain('12');
		expect(membersCard.textContent).toContain('9 of 12 members');

		const projectsCard = screen.getByTestId('tenant-stat-usage-projects');
		expect(projectsCard.textContent).toContain('7');

		const scheduledCard = screen.getByTestId('tenant-stat-usage-scheduled');
		expect(scheduledCard.textContent).toContain('3');

		// Freshness contract: the snapshot carries when it was computed and
		// the page names that instant next to the numbers.
		const shell = screen.getByTestId('staff-tenant-usage-page');
		expect(shell.textContent).toContain('Computed Aug 26, 2026');

		// The Usage tab is active inside the section nav.
		const activeTab = screen.getByRole('tab', { name: 'Usage' });
		expect(activeTab.getAttribute('aria-selected')).toBe('true');
	});

	test('shows no-activity copy when the tenant has no recorded activity', () => {
		mocks.toStaffTenantUsage.mockReturnValue({
			...USAGE,
			lastActivityAt: null,
		});

		renderRouteComponent(Route);

		expect(screen.getByText('No activity recorded yet')).toBeTruthy();
	});

	test('renders the usage error view inside the shell when the usage query fails', () => {
		mocks.useStaffTenantUsageQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsageQuery>(
				buildQueryResult({
					error: {
						status: 403,
						responseStatusCode: 403,
						title: 'Forbidden',
						detail: 'Missing permission',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		// Transparent failure: the error view replaces the cards, the shell
		// (identity + tabs) still renders so the user keeps their bearings.
		expect(screen.getByTestId('staff-tenant-usage-page')).toBeTruthy();
		expect(screen.queryByTestId('tenant-stat-usage-members')).toBeNull();
	});
});
