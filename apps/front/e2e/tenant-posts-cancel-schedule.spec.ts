import { expect, test } from '@playwright/test';

import { API_BASE_URL, getSessionTokenFromBrowser } from './helpers/api';
import {
	loginAsTenantUser,
	SINGLE_TENANT_USER_CREDENTIALS,
} from './helpers/login';

// Real form login from a clean context, as the other tenant posts specs do.
// French browser language: the date field reads dd/mm/yyyy and the messages are French.
test.use({ storageState: { cookies: [], origins: [] }, locale: 'fr-FR' });

const pad = (value: number) => String(value).padStart(2, '0');

/** Three days ahead, inside the queue's window, as the French date field reads it. */
const inThreeDays = () => {
	const day = new Date(Date.now() + 3 * 86_400_000);
	return `${pad(day.getDate())}/${pad(day.getMonth() + 1)}/${day.getFullYear()}`;
};

// The e2e stack runs the API with the faked provider and one seeded Bluesky
// account for Acme; the seeded member holds tenant.posts.publish.
test.describe(
	'tenant posts cancel schedule',
	{ tag: ['@tenant-workspace', '@3159'] },
	() => {
		test('cancelling from the queue removes the row and the post is a draft again', async ({
			page,
		}) => {
			await loginAsTenantUser(page, SINGLE_TENANT_USER_CREDENTIALS);

			const postBody = `Cancel schedule e2e ${Date.now()}`;
			await page.goto('/tenant/posts/drafts');
			await page.getByTestId('tenant-posts-new-post').click();
			await page.getByTestId('tenant-posts-create-body').fill(postBody);
			const targets = page.locator(
				'[data-testid^="tenant-posts-publish-target-"]',
			);
			await expect(targets.first()).toBeVisible();
			await targets
				.all()
				.then((boxes) => Promise.all(boxes.map((box) => box.check())));
			await page.getByTestId('tenant-posts-schedule-date').fill(inThreeDays());
			await page.getByTestId('tenant-posts-schedule-time').fill('10:30');
			// Leaving before the schedule is answered aborts it: wait for the answer.
			const scheduled = page.waitForResponse(
				(response) =>
					/\/posts\/[^/]+\/schedule$/.test(response.url()) &&
					response.request().method() === 'POST',
			);
			await page.getByTestId('tenant-posts-schedule-submit').click();
			const scheduleResponse = await scheduled;
			expect(scheduleResponse.status()).toBe(201);
			const postId = /\/posts\/([^/]+)\/schedule/.exec(
				scheduleResponse.url(),
			)?.[1];
			const tenantId =
				scheduleResponse.request().headers()['x-publyapp-tenantid'] ?? '';
			expect(postId).toBeTruthy();
			const postStatus = async () => {
				const token = await getSessionTokenFromBrowser(page, 'tenant');
				const response = await page.request.get(
					`${API_BASE_URL}/posts/${postId}`,
					{
						headers: {
							'X-Session-Token': token ?? '',
							'X-PublyApp-TenantId': tenantId,
						},
					},
				);
				expect(response.status()).toBe(200);
				return ((await response.json()) as { status: string }).status;
			};
			expect(await postStatus()).toBe('scheduled');

			await page.goto('/tenant/posts/queue');
			const row = page
				.getByTestId('tenant-posts-queue-table')
				.locator('tr', { hasText: postBody });
			await expect(row).toBeVisible();

			await row.locator('[data-testid^="tenant-schedule-actions-"]').click();
			await page
				.getByRole('menuitem', { name: 'Annuler la planification' })
				.click();
			const dialog = page.getByRole('alertdialog');
			await expect(
				dialog.getByTestId('tenant-cancel-schedule-accounts'),
			).toBeVisible();
			await dialog
				.getByRole('button', { name: 'Annuler la planification' })
				.click();

			// The server's own answer, in French (the response `key`).
			await expect(page.getByText('Planification annulée')).toBeVisible();
			await expect(row).toHaveCount(0);

			// The post itself: no publication left, so it is a draft again.
			await expect.poll(postStatus).toBe('draft');
		});
	},
);
