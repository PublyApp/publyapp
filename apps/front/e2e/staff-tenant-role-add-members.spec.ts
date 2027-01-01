import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL, getSessionTokenFromBrowser } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

/**
 * #3093 — an organisation role gets members from the add panel, end to end
 * against the compose stack: the header button opens it (on the Members tab,
 * as on every tab), two people are chosen, the alert dialog names them, and
 * the SAVE is read back in a DIFFERENT request (a fresh load of the tab).
 * A member is then taken away again from the list, after a confirmation.
 *
 * Isolation: the run creates its OWN role in a seeded organisation through the
 * API and deletes it afterwards, so seeded roles are never changed.
 */

/** The code the demo seeder gives its first organisation (SeedConstants.Tenants.AcmeCode). */
const SEEDED_TENANT_CODE = 'acme-corp';

const authHeaders = async (page: Page) => {
	const token = await getSessionTokenFromBrowser(page, 'staff');
	expect(token, 'staff session token for the API').toBeDefined();
	return { 'X-Session-Token': token ?? '' };
};

const createRoleViaApi = async (page: Page, seed: string) => {
	const headers = await authHeaders(page);
	// The seeded organisation, by its code: never the newest one, which another
	// spec may have just created with nobody to add.
	const tenants = await page.request.get(
		`${API_BASE_URL}/staff/tenants?q=${SEEDED_TENANT_CODE}&limit=5`,
		{ headers },
	);
	expect(tenants.status(), 'list organisations').toBe(200);
	const tenantId = (
		(await tenants.json()) as { data: { id: string; code: string }[] }
	).data.find((tenant) => tenant.code === SEEDED_TENANT_CODE)?.id;
	expect(tenantId, 'the seeded organisation').toBeTruthy();
	const response = await page.request.post(
		`${API_BASE_URL}/staff/tenants/${tenantId}/roles`,
		{
			headers,
			data: {
				name: `#3093 e2e add members ${seed}`,
				description: 'Gets two members from the add panel',
				permissionKeys: ['tenant.posts.view'],
			},
		},
	);
	expect(response.status(), 'create throwaway role').toBe(201);
	const payload = (await response.json()) as {
		role?: { id?: string; name?: string };
	};
	expect(payload.role?.id, 'created role id').toBeTruthy();

	return {
		tenantId: tenantId as string,
		id: payload.role?.id as string,
		name: payload.role?.name as string,
	};
};

test.describe(
	'staff organisation role add members',
	{ tag: ['@staff-roles', '@3093'] },
	() => {
		let role: Awaited<ReturnType<typeof createRoleViaApi>>;

		test.beforeEach(async ({ page }) => {
			await loginAsStaffAdmin(page);
			role = await createRoleViaApi(
				page,
				`${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
			);
		});

		test.afterEach(async ({ page }) => {
			if (role?.id) {
				// Tolerate 404: a failed test may have left nothing to clean up.
				await page.request.delete(
					`${API_BASE_URL}/staff/tenants/${role.tenantId}/roles/${role.id}`,
					{ headers: await authHeaders(page) },
				);
			}
		});

		test('adds two people from the header, then removes one from the list', async ({
			page,
		}) => {
			await page.goto(
				`/staff/tenants/${role.tenantId}/roles/${role.id}/members`,
			);
			await page.getByTestId('staff-tenant-role-add-members').click();

			const panel = page.getByRole('dialog', { name: 'Add members' });
			const rows = panel.locator('button[aria-pressed="false"]');
			await expect(rows.nth(1)).toBeVisible();

			// A row is named « Name, e-mail »: keep the e-mail to find the person later.
			const labels: string[] = [];
			for (const index of [0, 1]) {
				labels.push((await rows.nth(index).getAttribute('aria-label')) ?? '');
			}
			const emails = labels.map((label) =>
				label.slice(label.lastIndexOf(', ') + 2),
			);
			for (const label of labels) {
				await panel.getByRole('button', { name: label, exact: true }).click();
			}
			await panel.getByRole('button', { name: 'Add 2 people' }).click();

			// Nothing is saved before this dialog, which names what will be added.
			const confirm = page.getByRole('alertdialog');
			await expect(confirm).toContainText(
				`Give the ${role.name} role to 2 people?`,
			);
			const saved = page.waitForResponse(
				(response) =>
					response
						.url()
						.endsWith(
							`/staff/tenants/${role.tenantId}/roles/${role.id}/users/assign`,
						) &&
					response.request().method() === 'POST' &&
					response.status() === 200,
			);
			await confirm.getByRole('button', { name: 'Add 2 people' }).click();
			await saved;
			await expect(
				page.getByRole('dialog', { name: 'Add members' }),
			).toHaveCount(0);

			// Read back in another request: the members tab, loaded from scratch.
			await page.goto(
				`/staff/tenants/${role.tenantId}/roles/${role.id}/members`,
			);
			for (const email of emails) {
				await expect(page.getByText(email).first()).toBeVisible();
			}

			// The way out: the row menu asks first, then takes the role away.
			await page
				.getByRole('row', { name: new RegExp(emails[0] ?? '') })
				.getByRole('button', { name: /^Actions for/ })
				.click();
			await page
				.getByRole('menuitem', { name: 'Remove from this role' })
				.click();
			await page
				.getByRole('alertdialog')
				.getByRole('button', { name: 'Remove from this role' })
				.click();
			await expect(page.getByText(emails[0] ?? '')).toHaveCount(0);
			await expect(page.getByText(emails[1] ?? '').first()).toBeVisible();
		});
	},
);
