import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL, getSessionTokenFromBrowser } from './helpers/api';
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

/** Schedules a new post three days ahead and waits for the server's answer. */
const schedulePost = async (page: Page, postBody: string) => {
	await page.goto('/tenant/posts/drafts');
	await page.getByTestId('tenant-posts-new-post').click();
	await page.getByTestId('tenant-posts-create-body').fill(postBody);
	const targets = page.locator('[data-testid^="tenant-posts-publish-target-"]');
	await expect(targets.first()).toBeVisible();
	await targets
		.all()
		.then((boxes) => Promise.all(boxes.map((box) => box.check())));
	await page.getByTestId('tenant-posts-schedule-date').fill(inDays(3));
	await page.getByTestId('tenant-posts-schedule-time').fill('10:30');
	// Leaving before the schedule is answered aborts it: wait for the answer.
	const scheduled = page.waitForResponse(
		(response) =>
			/\/posts\/[^/]+\/schedule$/.test(response.url()) &&
			response.request().method() === 'POST',
	);
	await page.getByTestId('tenant-posts-schedule-submit').click();
	const response = await scheduled;
	expect(response.status()).toBe(201);
	return {
		postId: /\/posts\/([^/]+)\/schedule/.exec(response.url())?.[1] ?? '',
		tenantId: response.request().headers()['x-publyapp-tenantid'] ?? '',
	};
};

/** The scheduled instants of the post, read through the API. */
const instantsOf = async (
	page: Page,
	post: { postId: string; tenantId: string },
) => {
	const token = await getSessionTokenFromBrowser(page, 'tenant');
	const response = await page.request.get(
		`${API_BASE_URL}/posts/${post.postId}/publications`,
		{
			headers: {
				'X-Session-Token': token ?? '',
				'X-PublyApp-TenantId': post.tenantId,
			},
		},
	);
	expect(response.status()).toBe(200);
	const { data } = (await response.json()) as {
		data: { status: string; scheduledAtUtc: string }[];
	};
	return data.map((row) => `${row.status} ${row.scheduledAtUtc}`);
};

/** Types a new date in the open drawer and sends it. */
const moveTo = async (page: Page, days: number, time: string) => {
	const drawer = page.getByTestId('tenant-move-schedule-drawer');
	await expect(
		drawer.getByTestId('tenant-move-schedule-accounts'),
	).toBeVisible();
	await drawer.getByTestId('tenant-posts-schedule-date').fill(inDays(days));
	await drawer.getByTestId('tenant-posts-schedule-time').fill(time);
	const patched = page.waitForResponse(
		(response) =>
			/\/posts\/[^/]+\/schedule$/.test(response.url()) &&
			response.request().method() === 'PATCH',
	);
	await drawer.getByTestId('tenant-posts-schedule-submit').click();
	expect((await patched).status()).toBe(200);
	await expect(drawer).toHaveCount(0);
};

test.describe(
	'tenant posts move schedule',
	{ tag: ['@tenant-workspace', '@3159'] },
	() => {
		test('changing the date from the queue moves the post, as the API sees it', async ({
			page,
		}) => {
			await loginAsTenantUser(page, SINGLE_TENANT_USER_CREDENTIALS);
			const postBody = `Move schedule queue e2e ${Date.now()}`;
			const post = await schedulePost(page, postBody);
			const before = await instantsOf(page, post);

			await page.goto('/tenant/posts/queue');
			const row = page
				.getByTestId('tenant-posts-queue-table')
				.locator('tr', { hasText: postBody });
			await row.locator('[data-testid^="tenant-schedule-actions-"]').click();
			await page.getByRole('menuitem', { name: 'Changer la date' }).click();
			await moveTo(page, 6, '16:45');

			await expect
				.poll(async () => (await instantsOf(page, post)).join())
				.not.toBe(before.join());
			const after = await instantsOf(page, post);
			expect(after).toHaveLength(before.length);
			for (const line of after) {
				expect(line.startsWith('scheduled ')).toBe(true);
				expect(new Date(line.split(' ')[1] ?? '').getTime()).toBeGreaterThan(
					Date.now() + 5 * 86_400_000,
				);
			}
		});

		test('changing the date from the post page moves the post too', async ({
			page,
		}) => {
			await loginAsTenantUser(page, SINGLE_TENANT_USER_CREDENTIALS);
			const post = await schedulePost(
				page,
				`Move schedule page e2e ${Date.now()}`,
			);
			const before = await instantsOf(page, post);

			await page.goto(`/tenant/posts/${post.postId}/edit`);
			await page.getByTestId('tenant-schedule-actions-post-move').click();
			await moveTo(page, 7, '09:15');

			await expect
				.poll(async () => (await instantsOf(page, post)).join())
				.not.toBe(before.join());
		});
	},
);
