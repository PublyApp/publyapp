import { expect, test } from '@playwright/test';

import { loginAsStaffAdmin } from './helpers/login';

// The search box writes the list's address after a short delay. A row pressed
// inside that delay opens another page; the late write must not cancel it.
test.describe('list search then open a row', { tag: ['@auth'] }, () => {
	test('a row pressed right after typing in the search still opens', async ({
		page,
	}) => {
		await loginAsStaffAdmin(page);
		await page.goto('/staff/tenants');
		await expect(page.getByTestId('staff-tenants-table-rows')).toBeVisible();

		const acmeLink = page
			.getByRole('link', { name: 'Acme Corporation' })
			.first();
		await expect(acmeLink).toBeVisible();

		await page.getByTestId('staff-tenants-table-search').fill('Acme');
		await acmeLink.click();

		await page.waitForURL(/\/staff\/tenants\/[0-9a-f-]{36}$/);
		// Past the search delay: the list's address must not come back.
		await page.waitForTimeout(1000);
		await expect(page).toHaveURL(/\/staff\/tenants\/[0-9a-f-]{36}$/);
	});
});
