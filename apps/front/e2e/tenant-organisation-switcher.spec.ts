import { expect, test, type Page } from '@playwright/test';

import {
	loginAsTenantUser,
	MULTI_TENANT_USER_CREDENTIALS,
} from './helpers/login';

// A member of two organisations, in a clean context of its own.
test.use({ storageState: { cookies: [], origins: [] } });

const NAME = '[data-testid="tenant-workspace-tenant-name"]:visible';

const workspaceName = async (page: Page): Promise<string> => {
	const name = page.locator(NAME);
	await expect(name).toBeVisible();
	return (await name.textContent()) ?? '';
};

const switchTo = async (page: Page, otherThan: string) => {
	await page
		.locator('[data-testid="organisation-switcher-trigger"]:visible')
		.click();
	await page
		.getByRole('menuitemradio')
		.filter({ hasNotText: otherThan })
		.first()
		.click();
};

test.describe(
	'switching organisation without signing out',
	{ tag: ['@tenant-workspace', '@3048'] },
	() => {
		test('opens the other organisation home page, stays in it on Back, and never moves another tab', async ({
			page,
			context,
		}) => {
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await page.getByTestId('tenant-portal-row').first().click();
			const nameA = await workspaceName(page);

			const otherTab = await context.newPage();
			await otherTab.goto('/tenant/account');
			expect(await workspaceName(otherTab)).toBe(nameA);

			await page.goto('/tenant/posts/drafts');
			await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible();

			// The other organisation's home page, nothing of the first one.
			await switchTo(page, nameA);
			await expect(page).toHaveURL(/\/tenant\/account/);
			const nameB = await workspaceName(page);
			expect(nameB).not.toBe(nameA);
			await expect(page.getByTestId('tenant-posts-drafts-page')).toHaveCount(0);

			// Back stays in the new organisation.
			await page.goBack();
			expect(await workspaceName(page)).toBe(nameB);

			// The other tab keeps its own organisation, even after a reload.
			expect(await workspaceName(otherTab)).toBe(nameA);
			await otherTab.reload();
			expect(await workspaceName(otherTab)).toBe(nameA);
		});
	},
);
