import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

// On a phone the window scrolls under the frame's top bar, so what is pinned
// and what takes keyboard focus must clear that bar (and a form's action bar).
// A real touch context, not just a narrow desktop window.
test.use({
	viewport: { width: 390, height: 600 },
	hasTouch: true,
	isMobile: true,
});

const FIRST_RENDER_TIMEOUT = 15_000;

/** Whether the element is entirely in the strip between the bars and is what a
 * tap on its middle would hit. */
const strip = (page: Page) =>
	page.evaluate(() => {
		const bar = document
			.querySelector('[data-testid="app-shell-topbar"]')!
			.getBoundingClientRect();
		const actionBar = document
			.querySelector('.publy-form-action-bar')
			?.getBoundingClientRect();

		return { top: bar.bottom, bottom: actionBar?.top ?? innerHeight };
	});

const probeFocused = (page: Page) =>
	page.evaluate(() => {
		const element = document.activeElement;
		if (!element || !element.closest('main')) {
			return null;
		}
		// A control nobody sees (a file input behind its button, a switch's
		// own checkbox) is reached through the visible one next to it.
		const box = element.getBoundingClientRect();
		if (
			box.width < 2 ||
			getComputedStyle(element).opacity === '0' ||
			element.closest('[aria-hidden="true"]')
		) {
			return null;
		}
		const hit = document.elementFromPoint(
			box.left + box.width / 2,
			box.top + box.height / 2,
		);

		return {
			// One entry per control: the library's switch and checkbox are buttons
			// without a `name`, so the label or the id tells them apart.
			label:
				element.getAttribute('name') ||
				element.getAttribute('aria-label') ||
				element.id ||
				element.tagName,
			inActionBar: element.closest('.publy-form-action-bar') !== null,
			top: box.top,
			bottom: box.bottom,
			hit: hit === element || element.contains(hit) || !!hit?.contains(element),
		};
	});

test.describe(
	'phone: pinned chrome and focus clear the bars',
	{ tag: ['@shell', '@3043'] },
	() => {
		test('a scrolled list keeps its search fully visible and tappable under the top bar', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			await page.goto('/staff/staff-users');
			const search = page.locator('[data-list-toolbar] input').first();
			await expect(search).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
			await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

			await page.evaluate(() => scrollTo(0, 400));
			await expect
				.poll(() => page.evaluate(() => scrollY))
				.toBeGreaterThan(100);
			await page.waitForTimeout(300);

			const { top } = await strip(page);
			const box = (await search.boundingBox())!;
			expect(box.y).toBeGreaterThanOrEqual(top - 0.5);
			expect(box.y + box.height).toBeLessThanOrEqual(600);
			const hit = await search.evaluate((element) => {
				const rect = element.getBoundingClientRect();
				const found = document.elementFromPoint(
					rect.left + rect.width / 2,
					rect.top + rect.height / 2,
				);

				return found === element || element.contains(found);
			});
			expect(hit).toBe(true);
			await search.tap();
			await expect(search).toBeFocused();
		});

		test('Tab and Shift+Tab bring every field of a form fully into the strip between the bars', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			await page.goto('/staff/tenants/new');
			await expect(page.getByTestId('staff-tenant-create-page')).toBeVisible({
				timeout: FIRST_RENDER_TIMEOUT,
			});
			await expect(page.locator('.publy-form-action-bar')).toBeVisible();

			const seen = new Set<string>();
			const check = async (direction: 'Tab' | 'Shift+Tab') => {
				await page.keyboard.press(direction);
				await page.waitForTimeout(150);
				const focused = await probeFocused(page);
				if (!focused || focused.inActionBar) {
					return;
				}
				const { top, bottom } = await strip(page);
				seen.add(focused.label);
				expect(focused.hit, `${direction}: ${focused.label} is tappable`).toBe(
					true,
				);
				expect(
					focused.top,
					`${direction}: ${focused.label} clears the top bar`,
				).toBeGreaterThanOrEqual(top - 0.5);
				expect(
					focused.bottom,
					`${direction}: ${focused.label} clears the action bar`,
				).toBeLessThanOrEqual(bottom + 0.5);
			};

			for (let index = 0; index < 40; index += 1) {
				await check('Tab');
			}
			expect(seen.size).toBeGreaterThan(3);
			// The switch is a real stop of this form, not just a count.
			expect(seen).toContain('Default role');
			for (let index = 0; index < 40; index += 1) {
				await check('Shift+Tab');
			}
		});

		test('Shift+Tab through a long list never leaves the focused row under the pinned search', async ({
			page,
		}) => {
			const events = Array.from({ length: 60 }, (_, index) => ({
				id: `0197b8f0-3333-7ccc-8ccc-${String(index).padStart(12, '0')}`,
				action: 'tenant.created',
				userName: `Person ${index}`,
				userEmail: `person-${index}@example.com`,
				ipAddress: '10.0.0.1',
				targetId: null,
				createdAt: '2026-08-26T08:00:00Z',
			}));
			await page.route(`${API_BASE_URL}/staff/audit-logs**`, async (route) => {
				const { pathname } = new URL(route.request().url());
				await route.fulfill({
					json: pathname.endsWith('/actions')
						? { actions: [] }
						: { data: events, nextCursor: null },
				});
			});
			await loginAsStaffAdmin(page);
			await page.goto('/staff/audit-logs');
			await expect(page.locator('[data-history-event]')).toHaveCount(60, {
				timeout: FIRST_RENDER_TIMEOUT,
			});
			await page.evaluate(() => scrollTo(0, 1500));
			await page.locator('[data-history-event] button').nth(45).focus();

			for (let index = 0; index < 12; index += 1) {
				await page.keyboard.press('Shift+Tab');
				await page.waitForTimeout(150);
				const probe = await page.evaluate(() => {
					const element = document.activeElement;
					const row = element?.closest('[data-history-event]');
					if (!row) {
						return null;
					}
					const toolbar = document
						.querySelector('[data-list-toolbar]')!
						.getBoundingClientRect();

					return {
						rowTop: row.getBoundingClientRect().top,
						toolbarBottom: toolbar.bottom,
					};
				});
				if (probe) {
					expect(probe.rowTop).toBeGreaterThanOrEqual(
						probe.toolbarBottom - 0.5,
					);
				}
			}
		});
	},
);
