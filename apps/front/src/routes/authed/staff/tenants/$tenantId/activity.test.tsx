/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import type {
	TenantActivityRow,
	useTenantActivityQuery,
} from '~/lib/query/staff-tenant-activity';
import type { useStaffTenantDetailsQuery } from '~/lib/query/staff-tenants';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import type { TableSearchWireParams } from '~/lib/url-state/table-search-params';
import { stubHookResult } from '~/test-helpers/stub-hook-result';
import { stubWindowWidth } from '~/test-helpers/stub-window-width';

const mocks = vi.hoisted(() => ({
	activityQuery: {
		isPending: false,
		isLoading: false,
		isError: false,
		isSuccess: true,
		error: null as Error | null,
		data: undefined as
			| { data: Array<Record<string, unknown>>; nextCursor: string | null }
			| undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	detailsQuery: {
		isPending: false,
		isLoading: false,
		isError: false,
		isSuccess: true,
		error: null as Error | null,
		data: undefined as
			| {
					tenantId: string;
					name: string;
					status?: string | null;
					createdAt?: Date | null;
			  }
			| undefined,
		refetch: vi.fn<() => Promise<void>>(),
	},
	shouldLogoutForFailure: vi.fn<(failure: unknown) => boolean>(() => false),
	lastActivityVariables: undefined as
		| {
				tenantId: string;
				cursor?: string;
		  }
		| undefined,
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	search: {} as TableSearchWireParams,
}));

vi.mock('~/lib/query/staff-tenant-activity', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenant-activity')>();

	return {
		...actual,
		useTenantActivityQuery: vi.fn<typeof useTenantActivityQuery>(
			(variables) => {
				mocks.lastActivityVariables = variables;
				return stubHookResult<typeof useTenantActivityQuery>(
					mocks.activityQuery,
				);
			},
		),
	};
});

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();

	return {
		...actual,
		useStaffTenantDetailsQuery: vi.fn<typeof useStaffTenantDetailsQuery>(() =>
			stubHookResult<typeof useStaffTenantDetailsQuery>(mocks.detailsQuery),
		),
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({
		...routerEvents,
		invalidate: vi.fn<() => Promise<void>>(),
	}),
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
		useParams: () => ({
			tenantId: '11111111-1111-1111-1111-111111111111',
		}),
		useSearch: () => mocks.search,
	}),
	Link: ({
		to,
		children,
		params,
		...props
	}: {
		to: string;
		children: React.ReactNode;
		params?: Record<string, string>;
		[key: string]: unknown;
	}) => {
		let href = to;
		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}
		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	},
}));

const EN_LABELS: TestLabelMap = {
	'tenant-activity-page-title': 'Tenant Activity',
	'tenant-activity-page-description': 'Recent events for this tenant.',
	'tenant-activity-empty-title': 'No activity yet',
	'tenant-activity-empty-description':
		'Audit events for this tenant will appear here once tracked.',
	retry: 'Retry',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => {
			if (EN_LABELS[key] !== undefined) {
				return EN_LABELS[key];
			}
			// The component qualifies cross-namespace keys (`common:event`);
			// real i18next resolves those through the namespaces array.
			const separator = key.indexOf(':');
			if (separator !== -1) {
				return EN_LABELS[key.slice(separator + 1)] ?? key;
			}
			return key;
		},
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

import { routerEvents } from '~/__tests__/support/router-events';

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './activity';

const StaffTenantActivityPage = routeComponent(Route);

const activityRow = (overrides: Partial<TenantActivityRow> = {}) => ({
	id: '0197b8f0-3333-7ccc-8ccc-cccccccccccc',
	action: 'tenant.created',
	userName: 'Ada Admin',
	userEmail: 'ada@example.com',
	ipAddress: '10.0.0.1',
	targetId: null,
	createdAt: new Date('2026-08-26T08:00:00Z'),
	...overrides,
});

const seedDetails = () => ({
	tenantId: '11111111-1111-1111-1111-111111111111',
	name: 'Acme',
	status: 'active',
	createdAt: new Date('2026-01-01T00:00:00Z'),
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	mocks.activityQuery.isPending = false;
	mocks.activityQuery.isError = false;
	mocks.activityQuery.isSuccess = true;
	mocks.activityQuery.error = null;
	mocks.activityQuery.data = undefined;
	mocks.detailsQuery.isPending = false;
	mocks.detailsQuery.isError = false;
	mocks.detailsQuery.isSuccess = true;
	mocks.detailsQuery.error = null;
	mocks.detailsQuery.data = undefined;
	mocks.lastActivityVariables = undefined;
});

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS.full),
			isReady: true,
		}),
	};
});

describe('StaffTenantActivityPage', () => {
	test('renders the rows returned by the activity query', () => {
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.data = {
			data: [activityRow()],
			nextCursor: null,
		};

		render(<StaffTenantActivityPage />);

		expect(screen.getByTestId('staff-tenant-activity-page')).toBeTruthy();
		expect(screen.getByTestId('staff-tenant-activity-table-card')).toBeTruthy();
		expect(screen.getByText('Ada Admin')).toBeTruthy();
	});

	test('shows the empty state when the feed has zero rows', () => {
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.data = { data: [], nextCursor: null };

		render(<StaffTenantActivityPage />);

		expect(
			screen.getByTestId('staff-tenant-activity-table-empty'),
		).toBeTruthy();
		expect(screen.queryByTestId('staff-tenant-activity-table-card')).toBeNull();
	});

	test('shows the error state with a working retry', async () => {
		const user = userEvent.setup();
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.isError = true;
		mocks.activityQuery.isSuccess = false;
		mocks.activityQuery.error = new Error('network down');
		mocks.activityQuery.refetch.mockResolvedValue(undefined);

		render(<StaffTenantActivityPage />);

		expect(
			screen.getByTestId('staff-tenant-activity-table-error'),
		).toBeTruthy();

		await user.click(screen.getByRole('button', { name: 'Retry' }));
		await waitFor(() => {
			expect(mocks.activityQuery.refetch).toHaveBeenCalled();
		});
	});

	test('disables the next-page button when no next cursor exists', () => {
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.data = { data: [activityRow()], nextCursor: null };

		render(<StaffTenantActivityPage />);

		const next = screen.getByTestId(
			'staff-tenant-activity-table-next-page',
		) as HTMLButtonElement;
		expect(next.disabled).toBe(true);
	});

	test('advances the activity query with the next cursor on next page', async () => {
		const user = userEvent.setup();
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.data = {
			data: [activityRow()],
			nextCursor: '0197b8f0-4444-7ccc-8ccc-dddddddddddd',
		};

		render(<StaffTenantActivityPage />);

		const next = screen.getByTestId(
			'staff-tenant-activity-table-next-page',
		) as HTMLButtonElement;
		expect(next.disabled).toBe(false);

		await user.click(next);
		await waitFor(() => {
			expect(mocks.lastActivityVariables?.cursor).toBe(
				'0197b8f0-4444-7ccc-8ccc-dddddddddddd',
			);
		});
	});

	test('redirects to logout when the activity query fails with an auth error', () => {
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.isError = true;
		mocks.activityQuery.isSuccess = false;
		mocks.activityQuery.error = new Error('401');
		mocks.shouldLogoutForFailure.mockReturnValue(true);

		render(<StaffTenantActivityPage />);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});
});

describe('StaffTenantActivityPage on a phone', () => {
	beforeEach(() => stubWindowWidth(390));
	afterEach(() => vi.unstubAllGlobals());

	test('shows each event as a card with all its values and no table', () => {
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.data = {
			data: [activityRow({ targetId: 'target-7' })],
			nextCursor: null,
		};

		render(<StaffTenantActivityPage />);

		const cards = screen.getByTestId('staff-tenant-activity-table-phone-cards');
		expect(screen.queryByRole('grid')).toBeNull();
		for (const text of [
			'tenant.created',
			'Ada Admin',
			'ada@example.com',
			'target-7',
			'10.0.0.1',
		]) {
			expect(within(cards).getByText(text)).toBeTruthy();
		}
	});

	test('the Sort button changes the sort of the route', async () => {
		const user = userEvent.setup();
		mocks.detailsQuery.data = seedDetails();
		mocks.activityQuery.data = { data: [activityRow()], nextCursor: null };

		render(<StaffTenantActivityPage />);

		await user.click(screen.getByRole('button', { name: 'list-sorted-by' }));
		await user.click(
			screen.getByRole('button', { name: 'common:created-at · list-sort-asc' }),
		);
		expect(mocks.navigate).toHaveBeenCalled();
	});
});
