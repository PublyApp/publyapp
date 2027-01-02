import { expect, test, type Page } from '@playwright/test';

import {
	loginAsTenantUser,
	SINGLE_TENANT_USER_CREDENTIALS,
} from './helpers/login';

// Real form login from a clean context, French browser language (dd/mm/yyyy).
test.use({ storageState: { cookies: [], origins: [] }, locale: 'fr-FR' });

const pad = (value: number) => String(value).padStart(2, '0');
const inDays = (days: number) => {
	const day = new Date(Date.now() + days * 86_400_000);
	return `${pad(day.getDate())}/${pad(day.getMonth() + 1)}/${day.getFullYear()}`;
};

const drafts = (page: Page) => page.getByTestId('tenant-posts-drafts-table');
const rowOf = (page: Page, text: string) =>
	drafts(page).locator('tr', { hasText: text });

/** Writes a post in the create drawer; schedules it three days ahead when asked. */
const compose = async (page: Page, text: string, isScheduled: boolean) => {
	await page.getByTestId('tenant-posts-new-post').click();
	await page.getByTestId('tenant-posts-create-body').fill(text);
	if (!isScheduled) {
		await page.getByTestId('tenant-posts-create-save').click();
		await expect(page.getByTestId('tenant-posts-create-drawer')).toHaveCount(0);
		return;
	}
	const targets = page.locator('[data-testid^="tenant-posts-publish-target-"]');
	await expect(targets.first()).toBeVisible();
	await targets
		.all()
		.then((boxes) => Promise.all(boxes.map((box) => box.check())));
	await page.getByTestId('tenant-posts-schedule-date').fill(inDays(3));
	await page.getByTestId('tenant-posts-schedule-time').fill('10:30');
	const scheduled = page.waitForResponse(
		(response) =>
			/\/posts\/[^/]+\/schedule$/.test(response.url()) &&
			response.request().method() === 'POST',
	);
	await page.getByTestId('tenant-posts-schedule-submit').click();
	expect((await scheduled).status()).toBe(201);
};

test.describe(
	'tenant posts drafts page lists drafts only',
	{ tag: ['@tenant-workspace', '@3167'] },
	() => {
		test('a scheduled post leaves the drafts page, a draft stays, the queue has the scheduled one', async ({
			page,
		}) => {
			await loginAsTenantUser(page, SINGLE_TENANT_USER_CREDENTIALS);
			const stamp = Date.now();
			const draftText = `Drafts only kept draft ${stamp}`;
			const scheduledText = `Drafts only scheduled ${stamp}`;
			await page.goto('/tenant/posts/drafts');
			await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible();

			await compose(page, draftText, false);
			await expect(rowOf(page, draftText)).toHaveCount(1);

			await compose(page, scheduledText, true);

			// Scheduling takes the person to the queue, where the post is.
			await expect(page.getByTestId('tenant-posts-queue-table')).toBeVisible();
			await expect(
				page
					.getByTestId('tenant-posts-queue-table')
					.locator('tr', { hasText: scheduledText })
					.first(),
			).toBeVisible();

			// Back on the drafts in the app, with no reload: the list is read again,
			// the scheduled post is no draft and the draft is still there.
			await page.getByRole('tab', { name: 'Brouillons' }).click();
			await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible();
			await expect(rowOf(page, draftText)).toHaveCount(1);
			await expect(rowOf(page, scheduledText)).toHaveCount(0);
			await page.reload();
			await expect(rowOf(page, draftText)).toHaveCount(1);
			await expect(rowOf(page, scheduledText)).toHaveCount(0);
		});
	},
);
