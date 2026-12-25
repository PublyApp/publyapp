import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL } from './helpers/api';
import {
	loginAsTenantUser,
	MULTI_TENANT_USER_CREDENTIALS,
} from './helpers/login';

const TENANT_HEADER = 'x-publyapp-tenantid';
const SELECTED_TENANT_KEY = 'publyapp:selected-tenant-id';

// Own clean context: a real form login of a member of two organisations.
test.use({ storageState: { cookies: [], origins: [] } });

/** Every organisation id the page's API requests name. */
const trackTenantIds = (page: Page): Set<string> => {
	const ids = new Set<string>();
	page.on('request', (request) => {
		const id = request.headers()[TENANT_HEADER];
		if (id) {
			ids.add(id);
		}
	});
	return ids;
};

const workspaceName = async (page: Page): Promise<string> => {
	const name = page.getByTestId('tenant-workspace-tenant-name');
	await expect(name).toBeVisible();
	return (await name.textContent()) ?? '';
};

test.describe(
	'each tab keeps its own organisation',
	{ tag: ['@tenant-workspace', '@2833'] },
	() => {
		test('another tab choosing an organisation never moves or loses an open form', async ({
			page,
			context,
		}) => {
			// Tab 1: picks the first organisation, then types a draft for it.
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await expect(page.getByTestId('tenant-portal-picker')).toBeVisible();
			await page.getByTestId('tenant-portal-row').first().click();
			const nameA = await workspaceName(page);

			const idsInTab1 = trackTenantIds(page);
			await page.goto('/tenant/posts/drafts');
			await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible();
			await page.getByTestId('tenant-posts-new-post').click();
			const body = page.getByTestId('tenant-posts-create-body');
			await expect(body).toBeVisible();
			const typed = 'Typed in the first tab for the first organisation';
			await body.fill(typed);
			await expect.poll(() => idsInTab1.size).toBe(1);
			const [tenantIdA] = [...idsInTab1];

			// Tab 2: forgets its own choice, then picks the OTHER organisation
			// through the real picker.
			const tab2 = await context.newPage();
			const idsInTab2 = trackTenantIds(tab2);
			await tab2.goto('/tenant');
			await workspaceName(tab2);
			await tab2.evaluate((key) => {
				window.sessionStorage.removeItem(key);
				window.localStorage.removeItem(key);
			}, SELECTED_TENANT_KEY);
			await tab2.goto('/tenant');
			await expect(tab2.getByTestId('tenant-portal-picker')).toBeVisible();
			await tab2
				.getByTestId('tenant-portal-row')
				.filter({ hasNotText: nameA })
				.click();
			const nameB = await workspaceName(tab2);
			expect(nameB).not.toBe(nameA);

			// Tab 1 is untouched: same organisation, same text.
			await expect(page.getByTestId('tenant-workspace-tenant-name')).toHaveText(
				nameA,
			);
			await expect(body).toHaveValue(typed);

			// ... and saving it writes into the first organisation.
			const saveRequest = page.waitForRequest(
				(request) =>
					request.method() === 'POST' &&
					request.url().startsWith(`${API_BASE_URL}/posts`),
			);
			await page.getByTestId('tenant-posts-create-save').click();
			expect((await saveRequest).headers()[TENANT_HEADER]).toBe(tenantIdA);
			expect(idsInTab1.size).toBe(1);
			expect(idsInTab2.has(tenantIdA)).toBe(false);

			// A new tab opens on the last choice (the second organisation).
			const tab3 = await context.newPage();
			await tab3.goto('/tenant');
			await expect(tab3.getByTestId('tenant-workspace-tenant-name')).toHaveText(
				nameB,
			);

			// Signing out in tab 2 closes the others.
			await tab2.getByTestId('app-shell-user-menu-trigger').click();
			await tab2.getByTestId('app-shell-user-menu-logout').click();
			await expect(tab2).toHaveURL(/\/login/);
			await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
			await expect(tab3).toHaveURL(/\/login/, { timeout: 10_000 });
		});
	},
);
