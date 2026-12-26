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
			await expect.poll(() => workspaceName(page)).not.toBe(nameA);
			const nameB = await workspaceName(page);
			await expect(page.getByTestId('tenant-posts-drafts-page')).toHaveCount(0);

			// Back stays in the new organisation.
			await page.goBack();
			expect(await workspaceName(page)).toBe(nameB);

			// The other tab keeps its own organisation, even after a reload.
			expect(await workspaceName(otherTab)).toBe(nameA);
			await otherTab.reload();
			expect(await workspaceName(otherTab)).toBe(nameA);
		});

		test('asks before leaving a post being edited: Stay keeps the text, Leave opens the other home page, no request names the new organisation for the old post', async ({
			page,
		}) => {
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await page.getByTestId('tenant-portal-row').first().click();
			const nameA = await workspaceName(page);

			// A draft in the first organisation.
			await page.goto('/tenant/posts/drafts');
			await page.getByTestId('tenant-posts-new-post').click();
			await page
				.getByTestId('tenant-posts-create-body')
				.fill('A draft of the first organisation');
			const created = page.waitForResponse(
				(response) =>
					new URL(response.url()).pathname.endsWith('/posts') &&
					response.request().method() === 'POST',
			);
			await page.getByRole('button', { name: 'Save', exact: true }).click();
			const response = await created;
			const tenantA = response.request().headers()['x-tenant-id'];
			const { id: postId } = (await response.json()) as { id: string };

			await page.goto(`/tenant/posts/${postId}/edit`);
			const body = page.getByTestId('tenant-post-edit-body');
			const typed = 'More text, not saved';
			await body.fill(typed);

			const sent: { url: string; tenant: string | undefined }[] = [];
			page.on('request', (request) =>
				sent.push({
					url: request.url(),
					tenant: request.headers()['x-tenant-id'],
				}),
			);

			// Stay: the text, the organisation and the page are kept.
			await switchTo(page, nameA);
			await page.getByRole('button', { name: 'Stay' }).click();
			await expect(body).toHaveValue(typed);
			expect(await workspaceName(page)).toBe(nameA);
			await expect(page).toHaveURL(new RegExp(`/tenant/posts/${postId}/edit`));
			expect(
				sent.filter((r) => r.tenant !== tenantA && r.tenant !== undefined),
			).toEqual([]);

			// Leave: the other organisation's home page.
			await switchTo(page, nameA);
			await page.getByRole('button', { name: /^Leave( page)?$/ }).click();
			await expect(page).toHaveURL(/\/tenant\/account/);
			await expect.poll(() => workspaceName(page)).not.toBe(nameA);
			await page.waitForTimeout(500);
			expect(
				sent.filter(
					(r) => r.url.includes(`/posts/${postId}`) && r.tenant !== tenantA,
				),
			).toEqual([]);
		});

		test('typed text on a page form is asked about: Stay keeps it, Leave opens the other home page', async ({
			page,
		}) => {
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await page.getByTestId('tenant-portal-row').first().click();
			const nameA = await workspaceName(page);

			await page.goto('/tenant/account');
			const firstName = page.getByLabel('First name');
			await expect(firstName).toBeVisible();
			await firstName.fill('Typed, not saved');

			await switchTo(page, nameA);
			await page.getByRole('button', { name: 'Stay' }).click();
			await expect(firstName).toHaveValue('Typed, not saved');
			expect(await workspaceName(page)).toBe(nameA);

			await switchTo(page, nameA);
			await page.getByRole('button', { name: /^Leave( page)?$/ }).click();
			await expect.poll(() => workspaceName(page)).not.toBe(nameA);
			await expect(page.getByLabel('First name')).not.toHaveValue(
				'Typed, not saved',
			);
		});
	},
);
