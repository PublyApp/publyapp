import { expect, test } from '@playwright/test';

import { loginAsStaffAdmin, setLocaleCookie } from './helpers/login';

// The three menus of lot 1 open as a bottom sheet on a phone. A unit test
// cannot see it (no CSS), so this one does, in French: the sheet is named, it
// heads with the person, its rows are 52 px, and its close button is translated.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const SHEET = '[data-slot="responsive-menu-content"][data-mode="sheet"]';

test.describe('menus on a phone', { tag: ['@shell', '@i18n', '@2380'] }, () => {
	test.beforeEach(async ({ page }) => {
		await setLocaleCookie(page, 'fr');
		await loginAsStaffAdmin(page);
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	});

	test('the account menu is a sheet headed by the person, with a French close button', async ({
		page,
	}) => {
		await page.goto('/staff/dashboard/reports');
		await page
			.locator('[data-testid="app-shell-user-menu-trigger"]:visible')
			.click();

		const sheet = page.locator(SHEET);
		await expect(sheet).toBeVisible();
		await expect(sheet.getByRole('heading', { name: /\S/ })).toBeVisible();
		await expect(sheet.getByText('staff-admin@example.com')).toBeVisible();
		await expect(sheet.getByText('Langue', { exact: true })).toBeVisible();
		await expect(sheet.getByText('Thème', { exact: true })).toBeVisible();
		const row = sheet.getByTestId('app-shell-user-menu-logout');
		await expect(row).toBeVisible();
		expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(52);
		await expect(sheet.getByRole('button', { name: 'Fermer' })).toBeAttached();
		await expect(sheet.getByRole('button', { name: 'Close' })).toHaveCount(0);

		await page.keyboard.press('Escape');
		await expect(sheet).toBeHidden();
		await expect(
			page.locator('[data-testid="app-shell-user-menu-trigger"]:visible'),
		).toBeFocused();
	});

	test('the export menu is a sheet with its two formats and a French close button', async ({
		page,
	}) => {
		await page.goto('/staff/dashboard/reports');
		await page
			.locator('[data-testid="staff-dashboard-export-trigger"]:visible')
			.click();

		const sheet = page.locator(SHEET);
		await expect(
			sheet.getByRole('heading', { name: 'Exporter' }),
		).toBeVisible();
		await expect(sheet.getByTestId('staff-dashboard-export-csv')).toBeVisible();
		await expect(
			sheet.getByTestId('staff-dashboard-export-json'),
		).toBeVisible();
		await expect(sheet.getByRole('button', { name: 'Fermer' })).toBeAttached();
		await expect(sheet.getByRole('button', { name: 'Close' })).toHaveCount(0);
	});
});

test.describe(
	'the language menu on a phone',
	{ tag: ['@public', '@i18n', '@2380'] },
	() => {
		test.use({ storageState: { cookies: [], origins: [] } });

		test('is a sheet with the languages and a French close button', async ({
			page,
		}) => {
			await setLocaleCookie(page, 'fr');
			await page.goto('/login');
			await page
				.locator('[data-testid="auth-layout-language-button"]:visible')
				.click();

			const sheet = page.locator(SHEET);
			await expect(
				sheet.getByRole('heading', { name: 'Langue' }),
			).toBeVisible();
			await expect(sheet.getByTestId('auth-layout-language-fr')).toBeVisible();
			await expect(sheet.getByTestId('auth-layout-language-en')).toBeVisible();
			await expect(
				sheet.getByRole('button', { name: 'Fermer' }),
			).toBeAttached();
			await expect(sheet.getByRole('button', { name: 'Close' })).toHaveCount(0);
		});
	},
);
