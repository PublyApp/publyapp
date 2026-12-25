import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

const TENANT_ID = '0197b8f0-6001-7aaa-8aaa-aaaaaaaaaaaa';

const openTenants = async (page: Page) => {
	await loginAsStaffAdmin(page);
	await page.route('**/staff/tenants**', async (route) => {
		const request = route.request();
		if (
			request.method() === 'GET' &&
			isApiPath(request.url(), '/staff/tenants')
		) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					data: [
						{
							id: TENANT_ID,
							name: 'Scroll Co',
							status: 'Active',
							usersCount: 1,
							maxUsers: 10,
						},
					],
					nextCursor: null,
				}),
			});
			return;
		}
		await route.fallback();
	});
	await page.goto('/staff/tenants');
	const rows = page.getByTestId('staff-tenants-table-rows');
	await expect(rows).toBeVisible({ timeout: 60_000 });
	await expect(rows.getByText('Scroll Co').first()).toBeVisible({
		timeout: 30_000,
	});
	const overflows = await rows.evaluate(
		(box) => box.scrollWidth > box.clientWidth,
	);
	expect(overflows, 'the list must be wider than the box').toBe(true);
	return rows;
};

test.describe(
	'list table sideways scroll',
	{ tag: ['@shell', '@3031'] },
	() => {
		test.use({ viewport: { width: 1100, height: 800 } });

		test('focusing the last column title moves the rows with it', async ({
			page,
		}) => {
			// A cold dev server compiles the page on first load: the whole test
			// needs more than the 30 s default.
			test.setTimeout(150_000);
			const rows = await openTenants(page);
			const head = page.locator('[data-pinned-head] thead');
			const lastTitle = head
				.locator('th')
				.filter({ has: page.locator('button:enabled') })
				.last();
			const lastButton = head.locator('button:enabled').last();
			await lastButton.focus();
			await expect(lastButton).toBeFocused();

			const column = await lastTitle.evaluate((th) =>
				[...(th.parentElement?.children ?? [])].indexOf(th),
			);
			const lastCell = rows
				.locator('tbody tr')
				.first()
				.locator('td')
				.nth(column);
			await expect
				.poll(async () => {
					const title = await lastTitle.boundingBox();
					const cell = await lastCell.boundingBox();
					return title && cell ? Math.abs(title.x - cell.x) : Number.NaN;
				})
				.toBeLessThanOrEqual(1);
		});

		test('a run of wheel steps ends where it was asked to, on the rows, the titles and the totals', async ({
			page,
		}) => {
			test.setTimeout(150_000);
			const rows = await openTenants(page);
			const box = await rows.boundingBox();
			expect(box).not.toBeNull();
			await page.mouse.move((box?.x ?? 0) + 300, (box?.y ?? 0) + 60);
			for (let step = 0; step < 40; step++) {
				await page.mouse.wheel(20, 0);
			}
			await expect
				.poll(() =>
					page.evaluate(() =>
						[
							'[data-testid="staff-tenants-table-rows"]',
							'[data-pinned-head]',
							'[data-pinned-foot]',
						].map((selector) => document.querySelector(selector)?.scrollLeft),
					),
				)
				.toEqual([800, 800, 800]);
		});
	},
);
