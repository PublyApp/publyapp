import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import {
	TENANT_ADMIN_CREDENTIALS,
	loginAsStaffAdmin,
	loginAsTenantUser,
	setLocaleCookie,
} from './helpers/login';

// The row menu of lot 2a opens as a bottom sheet on a phone. A unit test cannot
// see it (no CSS), so this one does, in French: the sheet is headed by the row,
// its rows are 52 px, and an impossible action is greyed with its reason.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const SHEET = '[data-slot="responsive-menu-content"][data-mode="sheet"]';

const mockGet = async (page: Page, path: string, payload: unknown) => {
	await page.route(`**${path}**`, async (route) => {
		if (
			route.request().method() !== 'GET' ||
			!isApiPath(route.request().url(), path)
		) {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(payload),
		});
	});
};

test.describe(
	'organisation members row menu on a phone',
	{ tag: ['@tenant-workspace', '@i18n', '@2380'] },
	() => {
		test.use({ storageState: { cookies: [], origins: [] } });

		test('is a sheet headed by the member, with a 52 px change-roles row', async ({
			page,
		}) => {
			const member = {
				id: '11111111-1111-1111-1111-111111111111',
				userAccountId: 'aaaaaaaa-1111-1111-1111-111111111111',
				email: 'member@acme.example.com',
				firstName: 'Mia',
				lastName: 'Member',
				avatarUrl: null,
				status: 'Active',
				isFullAccess: false,
				roles: [],
				roleItems: [],
			};
			await mockGet(page, '/users', { data: [member], nextCursor: null });
			await mockGet(page, '/invitations', { data: [], nextCursor: null });
			await setLocaleCookie(page, 'fr');
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/settings/members');

			await page.getByTestId(`tenant-member-actions-${member.id}`).click();

			const sheet = page.locator(SHEET);
			await expect(sheet).toBeVisible();
			await expect(
				sheet.getByRole('heading', { name: 'Actions pour Mia Member' }),
			).toBeVisible();
			await expect(sheet.getByText('member@acme.example.com')).toBeVisible();
			const row = sheet.getByTestId('tenant-member-action-suspend');
			await expect(row).toBeVisible();
			expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(52);
			await expect(
				sheet.getByRole('button', { name: 'Fermer' }),
			).toBeAttached();
		});
	},
);

// A job row has no menu on a phone (its card opens the detail), and the table
// starts at 768 px, where the menu is already a dropdown: the entries are
// proven in that dropdown.
test.describe(
	'jobs row menu',
	{ tag: ['@staff-jobs', '@i18n', '@2380'] },
	() => {
		test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false });

		const id = 'aaaaaaaa-0000-0000-0000-000000000002';
		const deadLetter = (requeuedAt: string | null) => ({
			data: [
				{
					id,
					jobType: 'SendEmailJob',
					externalStateStatus: 6,
					attempts: 5,
					failedAt: '2026-08-25T18:00:00Z',
					requeuedAt,
					tenantName: 'Atelier du quai',
				},
			],
			nextCursor: null,
		});
		const openMenu = async (page: Page) => {
			await page
				.getByTestId('staff-jobs-dead-letter-table')
				.getByRole('button', { name: 'SendEmailJob', exact: true })
				.click();
			const menu = page.locator(
				'[data-slot="responsive-menu-content"][data-mode="dropdown"]',
			);
			await expect(menu).toBeVisible();
			return menu;
		};

		test('without the right to requeue, the entry is not there and Inspect is', async ({
			page,
		}) => {
			await mockGet(page, '/staff/jobs/dead-letter', deadLetter(null));
			await mockGet(page, '/auth/scope-auth-data', {
				code: 'staff',
				isAdmin: false,
				permissions: ['staff.jobs.view'],
			});
			await setLocaleCookie(page, 'fr');
			await loginAsStaffAdmin(page);
			await page.goto('/staff/jobs/dead-letter');

			const menu = await openMenu(page);
			await expect(menu.getByTestId(`dead-letter-inspect-${id}`)).toBeVisible();
			await expect(menu.getByTestId(`dead-letter-requeue-${id}`)).toHaveCount(
				0,
			);
			// The grey line is for the phone sheet: the computer menu has none.
			await expect(menu.getByText('Atelier du quai')).toBeHidden();
		});

		test('an already requeued job greys Requeue and says why, in French', async ({
			page,
		}) => {
			await mockGet(
				page,
				'/staff/jobs/dead-letter',
				deadLetter('2026-08-26T09:00:00Z'),
			);
			await mockGet(page, '/auth/scope-auth-data', {
				code: 'staff',
				isAdmin: true,
				permissions: ['staff.jobs.view', 'staff.jobs.requeue'],
			});
			await setLocaleCookie(page, 'fr');
			await loginAsStaffAdmin(page);
			await page.goto('/staff/jobs/dead-letter');

			const menu = await openMenu(page);
			const requeue = menu.getByTestId(`dead-letter-requeue-${id}`);
			await expect(requeue).toHaveAttribute('aria-disabled', 'true');
			await expect(requeue).toContainText('Remettre en file');
			await expect(requeue).toContainText('Déjà remise en file');
			await expect(
				menu.getByTestId(`dead-letter-inspect-${id}`),
			).not.toHaveAttribute('aria-disabled', 'true');
		});
	},
);
