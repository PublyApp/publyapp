import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL, getSessionTokenFromBrowser } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

/**
 * #3093 — a staff role gets members from the add panel, end to end against
 * the compose stack: the header button opens it, two people are chosen, the
 * alert dialog names them, and the SAVE is read back in a DIFFERENT request
 * (the users tab of the same role, a fresh page load).
 *
 * Isolation: the run creates its OWN role through the API and deletes it
 * afterwards, so seeded roles are never changed.
 */

type CreatedRole = { id: string; name: string };

const createRoleViaApi = async (
	page: Page,
	seed: string,
): Promise<CreatedRole> => {
	const token = await getSessionTokenFromBrowser(page, 'staff');
	expect(token, 'staff session token for the API').toBeDefined();
	const response = await page.request.post(`${API_BASE_URL}/staff/roles/`, {
		headers: token ? { 'X-Session-Token': token } : undefined,
		data: {
			name: `#3093 e2e add members ${seed}`,
			description: 'Gets two members from the add panel',
			permissions: ['staff.users.list_for_staff'],
		},
	});
	expect(response.status(), 'create throwaway role').toBe(201);
	const payload = (await response.json()) as { roleId?: string; name?: string };
	expect(payload.roleId, 'created role id').toBeTruthy();

	return { id: payload.roleId as string, name: payload.name as string };
};

const deleteRoleViaApi = async (page: Page, roleId: string) => {
	const token = await getSessionTokenFromBrowser(page, 'staff');
	if (!token) {
		return;
	}
	// Tolerate 404: a failed test may have left nothing to clean up.
	await page.request.delete(`${API_BASE_URL}/staff/roles/${roleId}`, {
		headers: { 'X-Session-Token': token },
	});
};

test.describe(
	'staff role add members',
	{ tag: ['@staff-roles', '@3093'] },
	() => {
		let role: CreatedRole;

		test.beforeEach(async ({ page }) => {
			await loginAsStaffAdmin(page);
			role = await createRoleViaApi(
				page,
				`${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
			);
		});

		test.afterEach(async ({ page }) => {
			if (role?.id) {
				await deleteRoleViaApi(page, role.id);
			}
		});

		test('adds two people from the header and finds them in the role', async ({
			page,
		}) => {
			await page.goto(`/staff/roles/${role.id}`);
			// The button is in the header of the role, on its first tab.
			await page.getByTestId('staff-role-add-members').click();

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
					response.url().endsWith(`/staff/roles/${role.id}/users/assign`) &&
					response.request().method() === 'POST' &&
					response.status() === 200,
			);
			await confirm.getByRole('button', { name: 'Add 2 people' }).click();
			await saved;

			await expect(
				page.getByRole('dialog', { name: 'Add members' }),
			).toHaveCount(0);

			// Read back in another request: the users tab, loaded from scratch.
			await page.goto(`/staff/roles/${role.id}/users`);
			for (const email of emails) {
				await expect(page.getByText(email).first()).toBeVisible();
			}
		});
	},
);
