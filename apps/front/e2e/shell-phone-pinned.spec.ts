import { expect, test, type Page } from '@playwright/test';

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
			name: element.getAttribute('name') ?? element.tagName,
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
				seen.add(focused.name);
				expect(focused.hit, `${direction}: ${focused.name} is tappable`).toBe(
					true,
				);
				expect(
					focused.top,
					`${direction}: ${focused.name} clears the top bar`,
				).toBeGreaterThanOrEqual(top - 0.5);
				expect(
					focused.bottom,
					`${direction}: ${focused.name} clears the action bar`,
				).toBeLessThanOrEqual(bottom + 0.5);
			};

			for (let index = 0; index < 40; index += 1) {
				await check('Tab');
			}
			expect(seen.size).toBeGreaterThan(3);
			for (let index = 0; index < 40; index += 1) {
				await check('Shift+Tab');
			}
		});
	},
);
