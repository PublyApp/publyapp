import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import { TENANT_ADMIN_CREDENTIALS, loginAsTenantUser } from './helpers/login';

/**
 * A read-only table (the publication queue) is cards on a phone and a table
 * from 768 px up: never both in the page, never a sideways page, and the pager
 * sits under the last card instead of being pinned.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const queuePayload = {
	data: Array.from({ length: 8 }, (_, index) => ({
		publicationId: `0190aaaa-0000-7000-8000-00000000000${index}`,
		postId: `0190bbbb-0000-7000-8000-00000000000${index}`,
		postBodyPreview: `Post ${index} with a text long enough to wrap on a small screen`,
		accountDisplayHandle: '@service.communication.regionale@mastodon.social',
		accountProvider: 'mastodon',
		status: index === 1 ? 'failed' : 'scheduled',
		postStatus: 'scheduled',
		lastError: index === 1 ? 'The network said no' : null,
		customized: index === 0,
		scheduledAtUtc: new Date(
			Date.now() + (index + 1) * 3_600_000,
		).toISOString(),
		scheduledAtLocal: '2030-01-01T10:00:00',
		timeZone: 'Indian/Antananarivo',
	})),
	nextCursor: 'next',
};

const mockQueue = async (page: Page) => {
	await page.route('**/posts/publications**', async (route) => {
		if (
			route.request().method() !== 'GET' ||
			!isApiPath(route.request().url(), '/posts/publications')
		) {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(queuePayload),
		});
	});
};

const checkQueueCards = async (page: Page, width: number) => {
	await mockQueue(page);
	await page.setViewportSize({ width, height: 844 });
	await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
	await page.goto('/tenant/posts/queue');

	const cards = page.getByTestId('tenant-posts-queue-table-phone-cards');
	await expect(cards).toBeVisible();
	await expect(page.getByRole('grid')).toHaveCount(0);
	await expect(cards.getByRole('link', { name: /^Post 0/ })).toBeVisible();

	const sideways = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth,
	);
	expect(sideways).toBe(false);

	const footer = page.getByTestId('tenant-posts-queue-table-footer');
	await footer.scrollIntoViewIfNeeded();
	const position = await footer.evaluate(
		(element) => getComputedStyle(element).position,
	);
	expect(['static', 'relative']).toContain(position);
	const [last, pager] = await Promise.all([
		cards.locator(':scope > *').last().boundingBox(),
		footer.boundingBox(),
	]);
	expect(pager!.y).toBeGreaterThanOrEqual(last!.y + last!.height);

	await page.getByTestId('tenant-posts-queue-table-next-page').click();
	await expect(cards.getByRole('link', { name: /^Post 0/ })).toBeInViewport();
};

test.describe(
	'read-only tables on a phone',
	{ tag: ['@tenant-workspace', '@2380'] },
	() => {
		for (const width of [360, 390]) {
			test(`the queue is cards at ${width}px`, async ({ page }) =>
				checkQueueCards(page, width));
		}

		test('the queue is a table at 768px, with no card', async ({ page }) => {
			await mockQueue(page);
			await page.setViewportSize({ width: 768, height: 900 });
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/posts/queue');

			await expect(page.getByRole('grid')).toBeVisible();
			await expect(
				page.getByTestId('tenant-posts-queue-table-phone-cards'),
			).toHaveCount(0);
		});
	},
);
