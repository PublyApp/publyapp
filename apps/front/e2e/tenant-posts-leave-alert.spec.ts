import { expect, test, type Page } from '@playwright/test';

import {
	loginAsTenantUser,
	SINGLE_TENANT_ADMIN_CREDENTIALS,
} from './helpers/login';

// A real form login starts from `/login`: start unauthenticated (same pattern
// as tenant-post-image.spec.ts).
test.use({ storageState: { cookies: [], origins: [] } });

const VIEWPORTS = [
	{ name: 'desktop', width: 1280, height: 800 },
	{ name: 'phone', width: 390, height: 844 },
] as const;

// Below `md` the header action is hidden: the speed dial opens the drawer.
const reopen = async (page: Page) => {
	const headerAction = page.getByTestId('tenant-posts-new-post');
	if (await headerAction.isVisible()) {
		await headerAction.click();
	} else {
		await page.locator('button[data-speed-dial]').click();
	}
};

const openDrawer = async (page: Page, options: { viaTab?: boolean } = {}) => {
	await loginAsTenantUser(page, SINGLE_TENANT_ADMIN_CREDENTIALS);
	if (options.viaTab) {
		// An in-app step, so Back stays inside the app.
		await page.goto('/tenant/posts/history');
		await page.getByRole('tab', { name: 'Drafts' }).click();
	} else {
		await page.goto('/tenant/posts/drafts');
	}
	await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible();
	await reopen(page);
	const drawer = page.getByTestId('tenant-posts-create-drawer');
	await expect(drawer).toBeVisible();
	return drawer;
};

const typeAndPickImage = async (page: Page, text: string) => {
	await page.getByTestId('tenant-posts-create-body').fill(text);
	await page
		.getByTestId('tenant-posts-create-image-input')
		.setInputFiles(new URL('./fixtures/logo.png', import.meta.url).pathname);
	await expect(
		page.getByTestId('tenant-posts-create-image-preview'),
	).toBeVisible();
};

const question = (page: Page) => page.getByRole('alertdialog');

for (const viewport of VIEWPORTS) {
	test.describe(`@tenant-workspace @3070 create post leave alert on a ${viewport.name}`, () => {
		test.use({ viewport: { width: viewport.width, height: viewport.height } });

		test('Stay keeps the text and the image, Leave drops them', async ({
			page,
		}) => {
			const drawer = await openDrawer(page);
			await typeAndPickImage(page, `Leave alert ${Date.now()}`);

			await page.getByRole('button', { name: 'Cancel' }).click();
			await expect(question(page)).toBeVisible();
			await question(page).getByRole('button', { name: 'Stay' }).click();
			await expect(question(page)).toBeHidden();
			await expect(drawer).toBeVisible();
			await expect(page.getByTestId('tenant-posts-create-body')).toHaveValue(
				/Leave alert/,
			);
			await expect(
				page.getByTestId('tenant-posts-create-image-preview'),
			).toBeVisible();

			await page.keyboard.press('Escape');
			await expect(question(page)).toBeVisible();
			await question(page).getByRole('button', { name: 'Leave' }).click();
			await expect(drawer).toBeHidden();

			await reopen(page);
			await expect(page.getByTestId('tenant-posts-create-body')).toHaveValue(
				'',
			);
			await expect(
				page.getByTestId('tenant-posts-create-image-preview'),
			).toBeHidden();
		});

		test('an untouched drawer closes without a question', async ({ page }) => {
			const drawer = await openDrawer(page);

			await page.getByRole('button', { name: 'Cancel' }).click();

			await expect(drawer).toBeHidden();
			await expect(question(page)).toBeHidden();
		});

		test('the browser Back asks, and Stay keeps the text', async ({ page }) => {
			const drawer = await openDrawer(page, { viaTab: true });
			await page.getByTestId('tenant-posts-create-body').fill('Back me up');

			await page.goBack();

			await expect(question(page)).toBeVisible();
			await question(page).getByRole('button', { name: 'Stay' }).click();
			await expect(drawer).toBeVisible();
			await expect(page.getByTestId('tenant-posts-create-body')).toHaveValue(
				'Back me up',
			);
		});

		test('a save closes the drawer without a question', async ({ page }) => {
			const drawer = await openDrawer(page);
			await page
				.getByTestId('tenant-posts-create-body')
				.fill(`Saved without a question ${Date.now()}`);

			await page.getByTestId('tenant-posts-create-save').click();

			await expect(drawer).toBeHidden();
			await expect(question(page)).toBeHidden();
		});
	});
}

test.describe('@tenant-workspace @3070 the leave question owns the keyboard', () => {
	const stayInQuestion = async (page: Page) => {
		const dialog = question(page);
		await expect(dialog).toBeVisible();
		for (let step = 0; step < 4; step += 1) {
			// eslint-disable-next-line no-await-in-loop -- one Tab at a time
			await page.keyboard.press('Tab');
			// eslint-disable-next-line no-await-in-loop -- one Tab at a time
			await expect(dialog.locator(':focus')).toHaveCount(1);
		}
		await page.keyboard.press('Shift+Tab');
		await expect(dialog.locator(':focus')).toHaveCount(1);
	};

	test('Tab stays in the question of the new post drawer', async ({ page }) => {
		await openDrawer(page);
		await page.getByTestId('tenant-posts-create-body').fill('Keyboard only');

		await page.getByRole('button', { name: 'Cancel' }).click();

		await stayInQuestion(page);
	});

	test('Tab stays in the question of the invite drawer', async ({ page }) => {
		await loginAsTenantUser(page, SINGLE_TENANT_ADMIN_CREDENTIALS);
		await page.goto('/tenant/settings/members');
		await page.getByTestId('tenant-invite-member').click();
		const drawer = page.getByTestId('invite-member-drawer');
		await expect(drawer).toBeVisible();
		await drawer.getByLabel('Email address').fill('keyboard@example.com');

		await page.keyboard.press('Escape');

		await stayInQuestion(page);
	});
});
