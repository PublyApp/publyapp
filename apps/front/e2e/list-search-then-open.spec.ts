import { expect, test } from '@playwright/test';

import { loginAsStaffAdmin } from './helpers/login';

// A list's search box writes the address after a short delay. A row pressed
// inside that delay opens another page; the late write must not cancel it.
// On a fast machine the page opens before the delay is over, so the page's
// code files are slowed once the list is idle: the opening is still under way
// when the write fires.
const CODE_DELAY_MS = 1500;

const openRowRightAfterTyping = async (
	page: import('@playwright/test').Page,
	{ search, row }: { search: string; row: import('@playwright/test').Locator },
) => {
	const target = new URL((await row.getAttribute('href')) ?? '', page.url());
	await page.waitForLoadState('networkidle');
	await page.route(/\.js(\?|$)/, async (route) => {
		await new Promise((resolve) => setTimeout(resolve, CODE_DELAY_MS));
		await route.continue();
	});

	await page.getByTestId(search).fill('a');
	await row.click();

	// Well past the opening and the search delay: it must have landed.
	await expect
		.poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
		.toBe(target.pathname);
	await page.waitForTimeout(1000);
	expect(new URL(page.url()).pathname).toBe(target.pathname);
};

test.describe(
	'list search then open a row',
	{ tag: ['@auth', '@3142'] },
	() => {
		test('organisations list (the search field): a row pressed right after typing opens', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			await page.goto('/staff/tenants');
			const row = page.getByRole('link', { name: 'Acme Corporation' }).first();
			await expect(row).toBeVisible();

			await openRowRightAfterTyping(page, {
				search: 'staff-tenants-table-search',
				row,
			});
		});

		test("an organisation's users list (the table controller): a row pressed right after typing opens", async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			await page.goto('/staff/tenants');
			const acme = page.getByRole('link', { name: 'Acme Corporation' }).first();
			await expect(acme).toBeVisible();
			await page.goto(`${(await acme.getAttribute('href')) ?? ''}/users`);
			const rows = page.getByTestId('staff-tenant-users-table-rows');
			await expect(rows).toBeVisible({ timeout: 15_000 });

			await openRowRightAfterTyping(page, {
				search: 'staff-tenant-users-table-search',
				row: rows.getByRole('link').first(),
			});
		});
	},
);
