import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import type { AnyRouter } from '@tanstack/react-router';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import type { i18n as I18nInstance } from 'i18next';
import { createElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
/** @vitest-environment jsdom */
/**
 * #1400 round-1 review (MAJOR finding): the fourth bulk-bar page,
 * `tenant-users/$userId-organizations`, had NO label-in-name proof — its
 * legacy test only exercised `buildOrganizationColumnsForTests` and never
 * mounted the selection bar, so reintroducing
 * `aria-label="More actions"` under a visible "Bulk actions" on this page
 * kept the whole suite green.
 *
 * This suite mounts the REAL route object through a real `createRouter`
 * (same `.update()` wiring as `routeTree.gen.ts`, same harness precedent as
 * `staff-users-bulk-routing.test.tsx`) and the REAL production i18n init
 * helper (`createI18nFromResources` from `~/lib/i18n/shared`) fed the REAL
 * shipped `common` bundle (shared-ts `common.{en,fr}.json`) — the same instance
 * shape `__root.tsx` serves in production. `react-i18next` is NEVER mocked
 * here: the FR bundle is genuinely loaded (fallbackLng disabled by the shared
 * helper), so a missing key surfaces as the raw key string and fails loudly
 * instead of silently matching an EN-only synthetic `t`.
 *
 * It pins the WCAG 2.5.3 "label in name" contract on this page: the bulk
 * trigger's accessible name must EQUAL its visible "Bulk actions" label,
 * which holds structurally only while both come from the same `bulk-actions`
 * i18n key through `ui/bulk-actions-trigger`.
 *
 * Mocked at the seam only: the network-facing surface
 * (`~/lib/query/staff-global-tenant-users` hooks + row mappers), the link
 * drawer host, mutation toasts, and logout routing.
 */
import {
	addChildrenOf,
	widenOptions,
} from '~/__tests__/support/preload-harness';

vi.unmock('react-i18next');
import enLocale from '~/i18n/locales/en';
import frLocale from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';
import type { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';
import type {
	GlobalTenantUserCompaniesBulkUnlinkInput,
	GlobalTenantUserCompaniesLinkInput,
	GlobalTenantUserCompaniesQueryVariables,
	GlobalTenantUserCompanyRow,
	toGlobalTenantUserCompanyRows,
} from '~/lib/query/staff-global-tenant-users';

import type { TenantUserCompanyBulkActionResult } from '@org/client-ts/models/index';
import {
	type I18nResources,
	type SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

type ToastFn = (message: string, description?: string) => void;

/** Fake query result: only the fields the tab reads, rows already mapped. */
type FakeCompaniesQuery = {
	data: { data: GlobalTenantUserCompanyRow[]; nextCursor: string | null };
	error: Error | null;
	isPending: boolean;
	isError: boolean;
	isFetching: boolean;
	refetch: () => Promise<void>;
};

const mocks = vi.hoisted(() => ({
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
	detailsCompanyCount: { value: 1 },
	toGlobalTenantUserCompanyRows: vi.fn<typeof toGlobalTenantUserCompanyRows>(),
	useGlobalTenantUserCompaniesQuery:
		vi.fn<
			(variables: GlobalTenantUserCompaniesQueryVariables) => FakeCompaniesQuery
		>(),
	useBulkUnlinkGlobalTenantUserCompaniesMutation: vi.fn<
		() => {
			mutateAsync: (
				input: GlobalTenantUserCompaniesBulkUnlinkInput,
			) => Promise<TenantUserCompanyBulkActionResult>;
			isPending: boolean;
		}
	>(),
	bulkUnlink: vi
		.fn<
			(
				input: GlobalTenantUserCompaniesBulkUnlinkInput,
			) => Promise<TenantUserCompanyBulkActionResult>
		>()
		.mockResolvedValue({ succeededCount: 1, failedCount: 0 }),
	toastSuccess: vi.fn<ToastFn>(),
	toastWarning: vi.fn<ToastFn>(),
	toastError: vi.fn<ToastFn>(),
}));

vi.mock('~/lib/query/staff-global-tenant-users', () => ({
	// The page passes these leaves to its stubbed query spec as opaque
	// `options` references, so empty leaves are enough.
	staffGlobalTenantUsersApi: { detail: {}, companies: {} },
	toGlobalTenantUserCompanyRows: mocks.toGlobalTenantUserCompanyRows,
	useGlobalTenantUserDetailsQuery: () => ({
		data: {},
		error: null,
		isPending: false,
		isError: false,
		refetch: () => Promise.resolve(),
	}),
	useGlobalTenantUserCompaniesQuery: mocks.useGlobalTenantUserCompaniesQuery,
	useLinkGlobalTenantUserCompaniesMutation: () => ({
		mutateAsync:
			vi.fn<
				(
					input: GlobalTenantUserCompaniesLinkInput,
				) => Promise<TenantUserCompanyBulkActionResult>
			>(),
		isPending: false,
	}),
	useBulkUnlinkGlobalTenantUserCompaniesMutation:
		mocks.useBulkUnlinkGlobalTenantUserCompaniesMutation,
	invalidateGlobalTenantUsers: () => Promise.resolve(),
	toGlobalTenantUserBulkUnlinkSummary: (result: {
		succeededCount?: number;
		failedCount?: number;
	}) => ({
		succeededCount: result?.succeededCount ?? 0,
		failedCount: result?.failedCount ?? 0,
		failedItems: [],
	}),
	globalTenantUserCrumbQuery: {},
	selectGlobalTenantUserCrumbName: () => null,
	toGlobalTenantUserDetails: () => ({
		id: '11111111-1111-1111-1111-111111111111',
		email: 'alex@example.com',
		firstName: 'Alex',
		lastName: 'User',
		status: 'Active',
		avatarUrl: null,
		companyCount: mocks.detailsCompanyCount.value,
		createdAt: null,
		updatedAt: null,
		displayName: 'Alex User',
	}),
}));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => actual.toStaffRights(VIEWERS[mocks.viewer]),
	};
});

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi
		.fn<typeof displayLocalMutationFailure>()
		.mockResolvedValue(undefined),
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		warning: mocks.toastWarning,
		error: mocks.toastError,
	},
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: () => false,
}));

// The link-organizations panel is irrelevant to the bulk bar; stubbed so the
// harness stays free of its router and query surface.
vi.mock('./_link-organizations-drawer', () => ({
	LinkOrganizationsCta: () => null,
	LinkOrganizationsDrawer: () => null,
}));

import { Route } from './$userId-organizations';

const RESOURCES: I18nResources = {
	en: { common: enLocale.common },
	fr: { common: frLocale.common },
};

const USER_ID = '11111111-1111-1111-1111-111111111111';
const TENANT_ID = '22222222-2222-2222-2222-222222222222';
const SECOND_TENANT_ID = '33333333-3333-3333-3333-333333333333';

// Same shape `toGlobalTenantUserCompanyRows` produces (itself mocked here).
const companyRows: GlobalTenantUserCompanyRow[] = [
	{
		id: TENANT_ID,
		name: 'Acme Corp',
		logoUrl: null,
		isFullAccess: false,
		canBeChanged: true,
		status: 'Active',
		createdAt: new Date('2026-07-01T09:00:00Z'),
		updatedAt: new Date('2026-07-02T10:00:00Z'),
	},
	{
		id: SECOND_TENANT_ID,
		name: 'Beta Inc',
		logoUrl: null,
		isFullAccess: false,
		canBeChanged: true,
		status: 'Active',
		createdAt: new Date('2026-07-01T09:00:00Z'),
		updatedAt: new Date('2026-07-02T10:00:00Z'),
	},
];

/** Row-checkbox accessible name derived FROM THE REAL BUNDLE of that
 * language (`select-row-named`: "Select {{name}}" / "Sélectionner {{name}}")
 * — never hardcoded English. */
const rowCheckboxName = (
	language: SupportedLanguage,
	name = 'Acme Corp',
): string =>
	(language === 'en' ? enLocale.common : frLocale.common)[
		'select-row-named'
	].replace('{{name}}', name);

describe('#1400 tenant-user organizations tab: bulk trigger label-in-name (real router, real bundles)', () => {
	let i18n: I18nInstance;

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.viewer = 'full';
		mocks.detailsCompanyCount.value = 1;
		mocks.toGlobalTenantUserCompanyRows.mockReturnValue(companyRows);
		mocks.useGlobalTenantUserCompaniesQuery.mockReturnValue({
			data: { data: companyRows, nextCursor: null },
			error: null,
			isPending: false,
			isError: false,
			isFetching: false,
			refetch: () => Promise.resolve(),
		});
		mocks.useBulkUnlinkGlobalTenantUserCompaniesMutation.mockReturnValue({
			mutateAsync: mocks.bulkUnlink,
			isPending: false,
		});
	});

	afterEach(() => {
		cleanup();
	});

	const renderAtOrganizationsTab = async (
		language: SupportedLanguage,
	): Promise<void> => {
		i18n = createI18nFromResources(language, ['common'], RESOURCES);

		const rootRoute = createRootRoute({
			staticData: { crumbs: 'shell' },
			component: () => createElement(Outlet),
		});
		const layoutRoute = createRoute({
			getParentRoute: () => rootRoute,
			id: '/_authed-layout',
			staticData: { crumbs: 'shell' },
			component: () => createElement(Outlet),
		});
		// The PARAMETERIZED path, exactly as `routeTree.gen.ts` declares it —
		// a literal path here would drop `$userId` from `useParams`.
		const ROUTE_PATH = '/staff/tenant-users/details/$userId/organizations';
		const tabRoute = widenOptions<{
			update: (options: Record<string, unknown>) => void;
		}>(Route).update({
			id: `/_authed-layout${ROUTE_PATH}`,
			path: ROUTE_PATH,
			getParentRoute: () => layoutRoute,
		});
		const routeTree = addChildrenOf(rootRoute)([
			addChildrenOf(layoutRoute)([tabRoute]),
		]);

		const LIST_URL = `/staff/tenant-users/details/${USER_ID}/organizations`;
		const history = createMemoryHistory({
			initialEntries: [LIST_URL],
		});
		const queryClient = new QueryClient();
		const router: AnyRouter = createRouter(
			widenOptions<Parameters<typeof createRouter>[0]>({
				routeTree,
				history,
				context: { queryClient },
			}),
		);

		render(
			createElement(
				QueryClientProvider,
				{ client: queryClient },
				createElement(I18nextProvider, { i18n }),
				createElement(RouterProvider, { router }),
			),
		);

		await screen.findByTestId('tenant-user-companies-table');
	};

	for (const language of ['en', 'fr'] as const) {
		test(`(${language}) the bulk trigger accessible name equals its visible label`, async () => {
			await renderAtOrganizationsTab(language);

			fireEvent.click(
				await screen.findByRole('checkbox', {
					name: rowCheckboxName(language),
				}),
			);

			const expectedLabel =
				language === 'en' ? 'Bulk actions' : 'Actions groupées';
			const trigger = await screen.findByRole('button', {
				name: expectedLabel,
			});

			expect(trigger.getAttribute('aria-label')).toBe(expectedLabel);
			expect(trigger.textContent).toContain(expectedLabel);
			expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
			expect(
				screen.queryByRole('button', { name: "Plus d'actions" }),
			).toBeNull();
		});
	}

	test('(en) #2724 the counter shows the live-membership total, not the listed page length', async () => {
		// The table lists one row; the details total says two: the counter must
		// follow the total (it used to count a size-1 companies page).
		mocks.detailsCompanyCount.value = 2;
		await renderAtOrganizationsTab('en');

		expect((await screen.findByTestId('company-count')).textContent).toBe(
			'2 linked organizations',
		);
		expect(
			mocks.useGlobalTenantUserCompaniesQuery.mock.calls.every(
				([variables]) => variables.size !== 1,
			),
		).toBe(true);
	});

	test('(en) a mixed selection counts and sends only the organisations the viewer may change', async () => {
		const [first, second] = companyRows;
		const mixed = [
			first,
			{ ...second, canBeChanged: false },
		] as typeof companyRows;
		mocks.toGlobalTenantUserCompanyRows.mockReturnValue(mixed);
		mocks.bulkUnlink.mockResolvedValue({
			succeededCount: 1,
			failedCount: 0,
			failedItems: [],
		});
		await renderAtOrganizationsTab('en');

		fireEvent.click(
			await screen.findByRole('checkbox', { name: rowCheckboxName('en') }),
		);
		fireEvent.click(
			await screen.findByRole('checkbox', {
				name: rowCheckboxName('en', 'Beta Inc'),
			}),
		);
		const trigger = await screen.findByRole('button', {
			name: 'Bulk actions',
			expanded: false,
		});
		fireEvent.click(trigger);
		fireEvent.click(
			await screen.findByRole('menuitem', {
				name: 'Remove from selected organizations',
			}),
		);

		expect(
			await screen.findByText(/1 organization your access does not cover/),
		).toBeTruthy();
		fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
		await waitFor(() =>
			expect(mocks.bulkUnlink).toHaveBeenCalledWith({
				userId: expect.any(String),
				tenantIds: [TENANT_ID],
			}),
		);
	});

	test('(en) a read-only viewer cannot tick rows', async () => {
		mocks.viewer = 'readOnly';
		await renderAtOrganizationsTab('en');

		await screen.findByTestId('company-count');
		expect(screen.queryByRole('checkbox')).toBeNull();
	});

	test('(en) the menu item comes from the real en bundle', async () => {
		await renderAtOrganizationsTab('en');

		fireEvent.click(
			await screen.findByRole('checkbox', { name: rowCheckboxName('en') }),
		);
		// Same floating-trigger race as `choose-bulk-action.ts`: the trigger can
		// render before Base UI wires its pointer props, swallowing the click.
		const trigger = await screen.findByRole('button', {
			name: 'Bulk actions',
			expanded: false,
		});
		fireEvent.click(trigger);
		await waitFor(() =>
			expect(trigger.getAttribute('aria-expanded')).toBe('true'),
		);

		expect(
			await screen.findByRole('menuitem', {
				name: 'Remove from selected organizations',
			}),
		).toBeTruthy();
	});

	test('(fr) the menu item comes from the real fr bundle', async () => {
		await renderAtOrganizationsTab('fr');

		fireEvent.click(
			await screen.findByRole('checkbox', { name: rowCheckboxName('fr') }),
		);
		// Same floating-trigger race as `choose-bulk-action.ts`: the trigger can
		// render before Base UI wires its pointer props, swallowing the click.
		const trigger = await screen.findByRole('button', {
			name: 'Actions groupées',
			expanded: false,
		});
		fireEvent.click(trigger);
		await waitFor(() =>
			expect(trigger.getAttribute('aria-expanded')).toBe('true'),
		);

		expect(
			await screen.findByRole('menuitem', {
				name: 'Retirer des organisations sélectionnées',
			}),
		).toBeTruthy();
	});

	// #1605 defect-3: pin the filter-leave warning on BOTH the success and
	// partial-success paths of OrganizationsBulkActions. The mutation-toast
	// module is mocked at the seam, so `toastLocalMutationResult.success`
	// and `.error` are vi.fn() wired through `mocks` and inspectable directly.
	test('(en) a successful bulk-unlink raises the filter-leave warning on the success toast', async () => {
		mocks.bulkUnlink.mockResolvedValue({ succeededCount: 1, failedCount: 0 });

		await renderAtOrganizationsTab('en');

		fireEvent.click(
			await screen.findByRole('checkbox', { name: rowCheckboxName('en') }),
		);
		fireEvent.click(
			await screen.findByRole('checkbox', {
				name: rowCheckboxName('en', 'Beta Inc'),
			}),
		);
		const trigger = await screen.findByRole('button', {
			name: 'Bulk actions',
			expanded: false,
		});
		fireEvent.click(trigger);
		await waitFor(() =>
			expect(trigger.getAttribute('aria-expanded')).toBe('true'),
		);
		fireEvent.click(
			await screen.findByRole('menuitem', {
				name: 'Remove from selected organizations',
			}),
		);
		fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
		await waitFor(() =>
			expect(mocks.toastSuccess).toHaveBeenCalledWith(
				'Successfully removed this user from 1 organization.',
				'Some rows may no longer appear in the filtered view.',
			),
		);
	});

	test('(en) a partial-success bulk-unlink raises the filter-leave warning on the error toast', async () => {
		mocks.bulkUnlink.mockResolvedValue({
			succeededCount: 1,
			failedCount: 1,
			failedItems: [],
		});

		await renderAtOrganizationsTab('en');

		fireEvent.click(
			await screen.findByRole('checkbox', { name: rowCheckboxName('en') }),
		);
		fireEvent.click(
			await screen.findByRole('checkbox', {
				name: rowCheckboxName('en', 'Beta Inc'),
			}),
		);
		const trigger = await screen.findByRole('button', {
			name: 'Bulk actions',
			expanded: false,
		});
		fireEvent.click(trigger);
		await waitFor(() =>
			expect(trigger.getAttribute('aria-expanded')).toBe('true'),
		);
		fireEvent.click(
			await screen.findByRole('menuitem', {
				name: 'Remove from selected organizations',
			}),
		);
		fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				'Removed organizations: 1 · Failed: 1',
				'Some rows may no longer appear in the filtered view.',
			),
		);
	});

	test('(en) a fully-failed bulk-unlink suppresses the filter-leave warning', async () => {
		mocks.bulkUnlink.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [],
		});

		await renderAtOrganizationsTab('en');

		fireEvent.click(
			await screen.findByRole('checkbox', { name: rowCheckboxName('en') }),
		);
		const trigger = await screen.findByRole('button', {
			name: 'Bulk actions',
			expanded: false,
		});
		fireEvent.click(trigger);
		await waitFor(() =>
			expect(trigger.getAttribute('aria-expanded')).toBe('true'),
		);
		fireEvent.click(
			await screen.findByRole('menuitem', {
				name: 'Remove from selected organizations',
			}),
		);
		fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		// Total failure (succeededCount === 0): the second arg is undefined,
		// NOT the filter-leave warning.
		expect(mocks.toastError).toHaveBeenCalledWith(
			'Removed organizations: 0 · Failed: 1',
			undefined,
		);
		expect(mocks.toastError.mock.calls[0]).toHaveLength(2);
	});
});
