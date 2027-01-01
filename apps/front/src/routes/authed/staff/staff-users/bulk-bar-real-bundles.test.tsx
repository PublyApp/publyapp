import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
import { FULL_ACCESS_VIEWER } from '~/__tests__/support/staff-viewer';

vi.unmock('react-i18next');
import enLocale from '~/i18n/locales/en';
import frLocale from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';
import type {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import { toStaffRights } from '~/lib/permissions/use-staff-rights';
import type {
	useBulkDeleteStaffUsersMutation,
	useBulkReactivateStaffUsersMutation,
	useBulkSuspendStaffUsersMutation,
} from '~/lib/query/staff-users';
import { buildRowSelection } from '~/test-helpers/build-row-selection';

/**
 * #1400 — the bulk-actions trigger must speak the app's REAL locale bundles.
 *
 * The routing suites (`staff-users-bulk-routing.test.tsx`,
 * `tenants.test.tsx`, `$tenantId/users.test.tsx`) mock `react-i18next` with a
 * synthetic EN-only `t`, so a FR regression in any bulk-bar key is invisible
 * to them; FR coverage relied on the static key-coverage gate alone (issue
 * finding 2). This suite mounts `StaffUsersListBulkActions` through the REAL
 * production init helper (`createI18nFromResources` from `~/lib/i18n/shared`)
 * fed the REAL shipped `common` bundle (shared-ts `common.{en,fr}.json`) — the
 * same instance shape `__root.tsx` serves in production, no synthetic `t`
 * anywhere — and pins the bar's texts per language. (The tenants bar joins
 * this suite once #1400 extracts the shared trigger and exports the
 * component.)
 *
 * It also pins the WCAG 2.5.3 "label in name" contract (#1400 finding 1):
 * the trigger's accessible name must EQUAL its visible label, which holds
 * structurally only while both come from the same i18n key.
 *
 * Mocked at the seam only: the mutation hooks and toasts. Never
 * `react-i18next`.
 */
/**
 * @vitest-environment jsdom
 */
import { UserStatusObject } from '@org/client-ts/models/index';
import {
	type I18nResources,
	type SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

import { StaffUsersListBulkActions } from './_list-bulk-actions';

const mocks = vi.hoisted(() => ({
	bulkSuspend:
		vi.fn<ReturnType<typeof useBulkSuspendStaffUsersMutation>['mutateAsync']>(),
	toastSuccess: vi.fn<(typeof toastLocalMutationResult)['success']>(),
	toastError: vi.fn<(typeof toastLocalMutationResult)['error']>(),
	displayLocalMutationFailure: vi
		.fn<typeof displayLocalMutationFailure>()
		.mockResolvedValue(undefined),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayLocalMutationFailure,
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		warning: vi.fn<(typeof toastLocalMutationResult)['warning']>(),
		error: mocks.toastError,
	},
}));

vi.mock('~/lib/query/staff-users', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-users')>();
	return {
		...actual,
		useStaffUsersQuery: () => ({ data: undefined, isPending: false }),
		useBulkSuspendStaffUsersMutation: () => ({
			mutateAsync: mocks.bulkSuspend,
			isPending: false,
		}),
		useBulkReactivateStaffUsersMutation: () => ({
			mutateAsync:
				vi.fn<
					ReturnType<typeof useBulkReactivateStaffUsersMutation>['mutateAsync']
				>(),
			isPending: false,
		}),
		useBulkDeleteStaffUsersMutation: () => ({
			mutateAsync:
				vi.fn<
					ReturnType<typeof useBulkDeleteStaffUsersMutation>['mutateAsync']
				>(),
			isPending: false,
		}),
	};
});

// The export surface pulls XLSX machinery irrelevant to this suite.
vi.mock('../_staff-list-team', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../_staff-list-team')>();
	return {
		...actual,
		useStaffTeamOverview: () => ({
			counts: { staff: 10, invitations: 10, roles: 7 },
			staff: [],
			invitations: [],
			roles: [],
		}),
	};
});

vi.mock('~/routes/authed/staff/staff-list-export-selected', () => ({
	StaffListExportSelectedAction: () => null,
	StaffListExportSelectedButton: () => null,
}));

/** REAL init helper, REAL shipped bundles — never re-states production init
 * (same discipline as `src/lib/i18n/trans-render.guard.test.tsx`). */
const RESOURCES: I18nResources = {
	en: {
		common: enLocale.common,
		'response-message': enLocale['response-message'],
	},
	fr: {
		common: frLocale.common,
		'response-message': frLocale['response-message'],
	},
};

const USER_A = '11111111-1111-1111-1111-111111111111';

const staffUserRow = {
	id: USER_A,
	email: 'alex@example.com',
	firstName: 'Alex',
	lastName: 'User',
	avatarUrl: null,
	isFullAccess: true,
	canBeChanged: true,
	roles: ['Staff Owner'],
	status: UserStatusObject.Active,
	displayName: 'Alex User',
	roleNames: [],
	openSessions: 0,
	lastSignInAt: null,
	invitedByName: null,
	createdAt: null,
};

const staffSelection = buildRowSelection([USER_A]);

describe('#1400 bulk bar speaks the real locale bundles', () => {
	let i18n: I18nInstance;

	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		cleanup();
	});

	const mountStaffBar = (language: SupportedLanguage) => {
		i18n = createI18nFromResources(
			language,
			['common', 'response-message'],
			RESOURCES,
		);
		render(
			createElement(
				QueryClientProvider,
				{ client: new QueryClient() },
				createElement(I18nextProvider, { i18n }),
				createElement(StaffUsersListBulkActions, {
					rows: [staffUserRow],
					selection: staffSelection,
					onSessionExpired: () => undefined,
					rights: toStaffRights(FULL_ACCESS_VIEWER),
				}),
			),
		);
	};

	for (const language of ['en', 'fr'] as const) {
		test(`staff-users bulk bar (${language}): visible label == accessible name == bundle text`, () => {
			mountStaffBar(language);

			const expectedLabel =
				language === 'en' ? 'Bulk actions' : 'Actions groupées';
			const trigger = screen.getByRole('button', { name: expectedLabel });

			expect(trigger.textContent).toContain(expectedLabel);
			expect(trigger.getAttribute('aria-label')).toBe(expectedLabel);
			expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
			expect(
				screen.queryByRole('button', { name: "Plus d'actions" }),
			).toBeNull();
		});
	}

	test('staff-users bulk menu items come from the fr bundle', () => {
		mountStaffBar('fr');

		fireEvent.click(screen.getByRole('button', { name: 'Actions groupées' }));

		expect(
			screen.getByRole('menuitem', { name: 'Réactiver la sélection' }),
		).toBeTruthy();
		expect(
			screen.getByRole('menuitem', { name: 'Suspendre la sélection' }),
		).toBeTruthy();
		expect(
			screen.getByRole('menuitem', { name: 'Supprimer la sélection' }),
		).toBeTruthy();
	});

	test.each([
		[
			'en',
			['Bulk actions', 'Suspend selected', 'Suspend'],
			'Alex User: Staff user is already suspended',
		],
		[
			'fr',
			['Actions groupées', 'Suspendre la sélection', 'Suspendre'],
			'Alex User : Le membre du staff est déjà suspendu',
		],
	] as const)(
		'a refusal is told in the words of the %s bundle',
		async (language, [trigger, item, confirm], expected) => {
			mocks.bulkSuspend.mockResolvedValue({
				succeededCount: 0,
				failedCount: 1,
				failedItems: [
					{ userId: USER_A, errorEscaped: 'staff-user-already-suspended' },
				],
			});
			mountStaffBar(language);

			fireEvent.click(screen.getByRole('button', { name: trigger }));
			fireEvent.click(screen.getByRole('menuitem', { name: item }));
			fireEvent.click(await screen.findByRole('button', { name: confirm }));

			await waitFor(() =>
				expect(mocks.toastError).toHaveBeenCalledWith(
					expect.any(String),
					expected,
				),
			);
		},
	);

	test('staff-users bulk menu items come from the en bundle', () => {
		mountStaffBar('en');

		fireEvent.click(screen.getByRole('button', { name: 'Bulk actions' }));

		expect(
			screen.getByRole('menuitem', { name: 'Reactivate selected' }),
		).toBeTruthy();
		expect(
			screen.getByRole('menuitem', { name: 'Suspend selected' }),
		).toBeTruthy();
		expect(
			screen.getByRole('menuitem', { name: 'Delete selected' }),
		).toBeTruthy();
	});
});
