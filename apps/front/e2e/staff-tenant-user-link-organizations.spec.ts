import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL, getSessionTokenFromBrowser } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

/**
 * #3093 — a person gets organisations from the add panel, end to end against
 * the compose stack: the header button opens it, two organisations are chosen,
 * the alert dialog names them, and the SAVE is read back from the API.
 *
 * Isolation: the run links a seeded person to organisations it did not belong
 * to, and takes exactly those links away afterwards.
 */

const authHeaders = async (page: Page) => {
	const token = await getSessionTokenFromBrowser(page, 'staff');
	expect(token, 'staff session token for the API').toBeDefined();
	return { 'X-Session-Token': token ?? '' };
};

const linkedTenantIds = async (page: Page, userId: string) => {
	const response = await page.request.get(
		`${API_BASE_URL}/staff/tenant-users/${userId}/companies?limit=100`,
		{ headers: await authHeaders(page) },
	);
	expect(response.status(), 'list the organisations of the person').toBe(200);
	const body = (await response.json()) as { data: { tenantId: string }[] };
	return body.data.map((row) => row.tenantId);
};

test.describe(
	'staff person link organisations',
	{ tag: ['@staff-users', '@3093'] },
	() => {
		let userId = '';
		let before: string[] = [];

		test.beforeEach(async ({ page }) => {
			await loginAsStaffAdmin(page);
			const headers = await authHeaders(page);
			// The seeded organisation, by its code: never the newest one, which
			// another spec may have just created with nobody in it.
			const tenants = await page.request.get(
				`${API_BASE_URL}/staff/tenants?q=acme-corp&limit=5`,
				{ headers },
			);
			const tenantId = (
				(await tenants.json()) as { data: { id: string; code: string }[] }
			).data.find((tenant) => tenant.code === 'acme-corp')?.id;
			const users = await page.request.get(
				`${API_BASE_URL}/staff/tenants/${tenantId}/users?limit=5`,
				{ headers },
			);
			expect(users.status(), 'list the people of an organisation').toBe(200);
			userId =
				((await users.json()) as { data: { id: string }[] }).data[0]?.id ?? '';
			expect(userId, 'a seeded person').toBeTruthy();
			before = await linkedTenantIds(page, userId);
		});

		test.afterEach(async ({ page }) => {
			const added = (await linkedTenantIds(page, userId)).filter(
				(id) => !before.includes(id),
			);
			if (added.length > 0) {
				await page.request.post(
					`${API_BASE_URL}/staff/tenant-users/${userId}/companies/bulk-remove`,
					{ headers: await authHeaders(page), data: { tenantIds: added } },
				);
			}
		});

		test('Back closes the drawer and keeps the page', async ({ page }) => {
			await page.goto(`/staff/tenant-users/details/${userId}/organizations`);
			await page.getByTestId('link-companies-button').click();
			const panel = page.getByRole('dialog', { name: 'Link organizations' });
			await expect(panel).toBeVisible();
			await expect(page).toHaveURL(/assign=1/);

			await page.goBack();

			await expect(panel).toBeHidden();
			await expect(page).toHaveURL(/\/organizations(\?|$)/);
			await expect(page.getByTestId('link-companies-button')).toBeVisible();
		});

		test('links the organisations it is offered, from the header', async ({
			page,
		}) => {
			await page.goto(`/staff/tenant-users/details/${userId}/organizations`);
			await page.getByTestId('link-companies-button').click();

			const panel = page.getByRole('dialog', { name: 'Link organizations' });
			// An organisation the person already belongs to is greyed, not offered.
			const rows = panel.locator(
				'button[aria-pressed="false"]:not([disabled])',
			);
			await expect(rows.first()).toBeVisible();
			// The seed has three organisations: take what the person still lacks, two at most.
			const count = Math.min(2, await rows.count());
			const labels: string[] = [];
			for (let index = 0; index < count; index += 1) {
				labels.push((await rows.nth(index).getAttribute('aria-label')) ?? '');
			}
			for (const label of labels) {
				await panel.getByRole('button', { name: label, exact: true }).click();
			}
			const noun = count === 1 ? 'organization' : 'organizations';
			await panel
				.getByRole('button', { name: `Link ${count} ${noun}` })
				.click();

			// Nothing is saved before this dialog, which names what will be added.
			const confirm = page.getByRole('alertdialog');
			await expect(confirm).toContainText(
				`Link this person to ${count} ${noun}?`,
			);
			const saved = page.waitForResponse(
				(response) =>
					response.url().endsWith(`/staff/tenant-users/${userId}/companies`) &&
					response.request().method() === 'POST' &&
					response.status() === 200,
			);
			await confirm
				.getByRole('button', { name: `Link ${count} ${noun}` })
				.click();
			await saved;
			await expect(
				page.getByRole('dialog', { name: 'Link organizations' }),
			).toHaveCount(0);

			// Read back in another request.
			const after = await linkedTenantIds(page, userId);
			expect(after.length).toBe(before.length + count);
		});
	},
);
