import { expect, test, type Page } from '@playwright/test';

import {
	loginAsTenantUser,
	MULTI_TENANT_USER_CREDENTIALS,
} from './helpers/login';

// A member of two organisations, in a clean context of its own.
test.use({ storageState: { cookies: [], origins: [] } });

// The header every tenant request carries (Playwright lowercases the names).
const TENANT_HEADER = 'x-publyapp-tenantid';

const NAME = '[data-testid="tenant-workspace-tenant-name"]:visible';

const workspaceName = async (page: Page): Promise<string> => {
	const name = page.locator(NAME);
	await expect(name).toBeVisible();
	return (await name.textContent()) ?? '';
};

// Saves a draft of the organisation on screen; answers the organisation the
// request named and the id of the draft.
const saveDraft = async (page: Page, text: string) => {
	await page.getByTestId('tenant-posts-new-post').click();
	await page.getByTestId('tenant-posts-create-body').fill(text);
	const created = page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname.endsWith('/posts') &&
			response.request().method() === 'POST',
	);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	const response = await created;
	const tenant = response.request().headers()[TENANT_HEADER];
	expect(tenant).toBeTruthy();
	const { id } = (await response.json()) as { id: string };
	return { tenant, id };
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

		test('asks before leaving a post being edited: Stay keeps the text, Leave opens the other home page, nothing is written under the new organisation', async ({
			page,
		}) => {
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await page.getByTestId('tenant-portal-row').first().click();
			const nameA = await workspaceName(page);

			// A draft in the first organisation.
			await page.goto('/tenant/posts/drafts');
			const { tenant: tenantA, id: postId } = await saveDraft(
				page,
				'A draft of the first organisation',
			);

			await page.goto(`/tenant/posts/${postId}/edit`);
			const body = page.getByTestId('tenant-post-edit-body');
			const typed = 'More text, not saved';
			await body.fill(typed);

			const sent: {
				url: string;
				method: string;
				tenant: string | undefined;
			}[] = [];
			page.on('request', (request) =>
				sent.push({
					url: request.url(),
					method: request.method(),
					tenant: request.headers()[TENANT_HEADER],
				}),
			);

			// Stay: the text, the organisation and the page are kept.
			await switchTo(page, nameA);
			await page.getByRole('button', { name: 'Stay' }).click();
			await expect(body).toHaveValue(typed);
			expect(await workspaceName(page)).toBe(nameA);
			await expect(page).toHaveURL(new RegExp(`/tenant/posts/${postId}/edit`));
			expect(
				sent.filter((r) => r.tenant !== undefined && r.tenant !== tenantA),
			).toEqual([]);

			// Leave: the other organisation's home page.
			await switchTo(page, nameA);
			await page.getByRole('button', { name: /^Leave( page)?$/ }).click();
			await expect(page).toHaveURL(/\/tenant\/account/);
			await expect.poll(() => workspaceName(page)).not.toBe(nameA);
			await page.waitForTimeout(500);
			// The page that is left may still read once under the new organisation
			// (it answers "not found"); nothing is written.
			expect(
				sent.filter(
					(r) =>
						r.method !== 'GET' &&
						r.tenant !== undefined &&
						r.tenant !== tenantA,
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

		test('while the home page is slow to load, the name, the page and every request name one organisation', async ({
			page,
		}) => {
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await page.getByTestId('tenant-portal-row').first().click();
			const nameA = await workspaceName(page);
			await page.goto('/tenant/posts/drafts');
			const a = await saveDraft(page, 'DRAFT-OF-FIRST');
			await switchTo(page, nameA);
			await expect.poll(() => workspaceName(page)).not.toBe(nameA);
			const nameB = await workspaceName(page);
			await page.goto('/tenant/posts/drafts');
			const b = await saveDraft(page, 'DRAFT-OF-SECOND');
			expect(b.tenant).not.toBe(a.tenant);
			await page.goto('/tenant/posts/drafts');
			await switchTo(page, nameB);
			await expect.poll(() => workspaceName(page)).toBe(nameA);

			// From now on every script is slow, so the home page loads late.
			const tenantOfName = new Map([
				[nameA, a.tenant],
				[nameB, b.tenant],
			]);
			await page.route(/\.js(\?.*)?$/, async (route) => {
				await new Promise((resolve) => setTimeout(resolve, 3000));
				await route.continue();
			});
			let frame = 0;
			const requests: { frame: number; tenant: string }[] = [];
			const posts: { tenant: string | undefined }[] = [];
			page.on('request', (request) => {
				const tenant = request.headers()[TENANT_HEADER];
				if (tenant !== undefined) {
					requests.push({ frame, tenant });
				}
				if (
					request.method() === 'POST' &&
					new URL(request.url()).pathname.endsWith('/posts')
				) {
					posts.push({ tenant });
				}
			});
			await switchTo(page, nameA);

			// While the page loads: at every moment the name shown and the drafts
			// shown belong to one organisation, and every request names the
			// organisation shown just before or just after it.
			const names: string[] = [];
			for (frame = 0; frame < 16; frame++) {
				const name = (await page.locator(NAME).first().textContent()) ?? '';
				const body = (await page.locator('body').textContent()) ?? '';
				const other = name === nameA ? 'DRAFT-OF-SECOND' : 'DRAFT-OF-FIRST';
				expect(body, `at ${name}`).not.toContain(other);
				names.push(name);
				await page.waitForTimeout(150);
			}
			expect(requests.length).toBeGreaterThan(0);
			for (const request of requests) {
				// Before the first frame, the name shown is the one being left: the
				// list read just before the switch names it.
				const shown = [
					names[request.frame - 1] ?? nameB,
					names[request.frame],
				].map((name) => tenantOfName.get(name ?? ''));
				expect(shown, `a request of frame ${request.frame}`).toContain(
					request.tenant,
				);
			}

			// A post typed during the wait goes where the header says.
			const shownDuringWait =
				(await page.locator(NAME).first().textContent()) ?? '';
			if (await page.getByTestId('tenant-posts-new-post').isVisible()) {
				await page.getByTestId('tenant-posts-new-post').click();
				await page
					.getByTestId('tenant-posts-create-body')
					.fill('TYPED-DURING-WAIT');
				await page.getByRole('button', { name: 'Save', exact: true }).click();
				await expect.poll(() => posts.length).toBeGreaterThan(0);
				expect(posts.at(-1)?.tenant).toBe(tenantOfName.get(shownDuringWait));
			}
		});
	},
);
