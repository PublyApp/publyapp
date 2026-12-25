import { expect, test } from '@playwright/test';

import { isApiPath } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

const TENANT_ID = '0197b8f0-6001-7aaa-8aaa-aaaaaaaaaaaa';

test.describe(
	'list table sideways scroll',
	{ tag: ['@shell', '@3031'] },
	() => {
		test.use({ viewport: { width: 1100, height: 800 } });

		test('focusing the last column title moves the rows with it', async ({
			page,
		}) => {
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
			await expect(rows).toBeVisible({ timeout: 90_000 });
			await expect(rows.getByText('Scroll Co').first()).toBeVisible({
				timeout: 30_000,
			});

			const head = page.locator('[data-pinned-head] thead');
			const lastTitle = head
				.locator('th')
				.filter({ has: page.locator('button:enabled') })
				.last();
			const overflows = await rows.evaluate(
				(box) => box.scrollWidth > box.clientWidth,
			);
			expect(overflows, 'the list must be wider than the box').toBe(true);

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
	},
);
