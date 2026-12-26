import {
	expect,
	test,
	type CDPSession,
	type Locator,
	type Page,
} from '@playwright/test';

import { loginAsStaffAdmin } from './helpers/login';

// The phone menu is the shared drawer, and a detail page has a back arrow.
// A real touch screen: every finger goes through the browser's own pipeline.
test.use({
	viewport: { width: 390, height: 844 },
	hasTouch: true,
	isMobile: true,
});

const FIRST_RENDER_TIMEOUT = 15_000;
const LIST = '/staff/tenants?q=Acme+Corporation';

const drawer = (page: Page) => page.locator('[data-slot="app-shell-drawer"]');
const menuButton = (page: Page) =>
	page.getByRole('button', { name: 'Open navigation menu' });

/** The right edge of the drawer on screen: 0 when it is all the way out. */
const reach = (page: Page) =>
	drawer(page).evaluate((el) => Math.round(el.getBoundingClientRect().right));

const swipeFromEdge = async (page: Page, to: number) => {
	const cdp: CDPSession = await page.context().newCDPSession(page);
	let t = Date.now() / 1000;
	const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => {
		t += 0.016;

		return cdp.send('Input.dispatchTouchEvent', {
			type,
			touchPoints: x === undefined ? [] : [{ x, y: 400, id: 1 }],
			timestamp: t,
		});
	};
	await send('touchStart', 6);
	for (let step = 1; step <= 8; step += 1) {
		await send('touchMove', 6 + ((to - 6) * step) / 8);
		await page.waitForTimeout(16);
	}
	await send('touchEnd');
	await cdp.detach();
};

const historyLength = (page: Page) => page.evaluate(() => history.length);

const openDetail = async (page: Page): Promise<Locator> => {
	await page.goto(LIST);
	const link = page.getByRole('link', { name: 'Acme Corporation' }).first();
	await expect(link).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
	await link.tap();
	await page.waitForURL(/\/staff\/tenants\/[0-9a-f-]{36}$/);

	return page.getByRole('button', { name: 'Back' });
};

test.describe('phone drawer @shell @3043', () => {
	test.beforeEach(async ({ page }) => {
		await loginAsStaffAdmin(page);
	});

	test('the menu button opens the drawer with the frame rail and panel; an entry closes it and navigates once', async ({
		page,
	}) => {
		await page.goto('/staff/dashboard');
		await expect(menuButton(page)).toBeVisible({
			timeout: FIRST_RENDER_TIMEOUT,
		});
		await menuButton(page).tap();
		const dialog = page.getByRole('dialog', { name: 'Navigation' });
		await expect(dialog).toBeVisible();
		await expect(
			dialog.getByRole('navigation', { name: 'Primary navigation' }),
		).toBeVisible();
		// One source: the drawer lists the frame's own links, in the same order.
		const hrefs = (links: Locator) =>
			links.evaluateAll((all) => all.map((link) => link.getAttribute('href')));
		expect(await hrefs(dialog.locator('nav a'))).toEqual(
			await hrefs(
				page.locator(
					'[data-testid="app-shell-rail"] a, [data-testid="app-shell-secondary-panel"] a',
				),
			),
		);
		// The drawer is over the top bar, not under it.
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						document.elementFromPoint(100, 30)?.closest('[role="dialog"]') !==
						null,
				),
			)
			.toBe(true);
		const before = await historyLength(page);

		await dialog.getByRole('link', { name: 'Reports' }).tap();

		await expect(page).toHaveURL(/\/staff\/dashboard\/reports/);
		await expect(drawer(page)).toHaveCount(0);
		expect(await historyLength(page)).toBe(before + 1);
	});

	test('a swipe from the left edge opens it, and it follows the finger', async ({
		page,
	}) => {
		await page.goto('/staff/staff-users');
		await expect(menuButton(page)).toBeVisible({
			timeout: FIRST_RENDER_TIMEOUT,
		});

		await swipeFromEdge(page, 320);

		await expect(drawer(page)).toBeVisible();
		await expect.poll(() => reach(page)).toBeGreaterThan(250);
	});

	test('on a detail page the arrow replaces the menu button, goes back to the list with its filter, and the menu stays reachable', async ({
		page,
	}) => {
		const arrow = await openDetail(page);
		await expect(arrow).toBeVisible();
		const box = await arrow.boundingBox();
		expect(box?.width).toBeGreaterThanOrEqual(44);
		// The bar's own menu button is invisible under the arrow: the only menu
		// button left is the one on the right.
		await expect(menuButton(page)).toHaveCount(1);
		await expect(menuButton(page)).toHaveAttribute(
			'data-testid',
			'app-shell-detail-menu',
		);

		// The edge is for going back here: no swipe opens the drawer.
		await swipeFromEdge(page, 320);
		await page.waitForTimeout(400);
		await expect(drawer(page)).toHaveCount(0);

		// The menu is one tap away, on the right.
		await page.getByTestId('app-shell-detail-menu').tap();
		await expect(
			page.getByRole('dialog', { name: 'Navigation' }),
		).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(drawer(page)).toHaveCount(0);

		await arrow.tap();

		await expect(page).toHaveURL(/\/staff\/tenants\?q=Acme\+Corporation/);
		await expect(
			page.getByRole('link', { name: 'Acme Corporation' }).first(),
		).toBeVisible();
	});

	test('a detail page opened by its address goes to the parent list', async ({
		page,
	}) => {
		const arrow = await openDetail(page);
		await page.reload();
		await expect(arrow).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });

		await arrow.tap();

		await expect(page).toHaveURL(/\/staff\/tenants$/);
	});

	test('opening and closing the drawer on a changed form asks nothing and loses nothing', async ({
		page,
	}) => {
		await page.goto('/staff/tenants/new');
		const field = page.getByRole('textbox').first();
		await expect(field).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
		await field.fill('Draft name');
		const before = await historyLength(page);

		await page.getByTestId('app-shell-detail-menu').tap();
		await expect(
			page.getByRole('dialog', { name: 'Navigation' }),
		).toBeVisible();
		await page.touchscreen.tap(380, 400);
		await expect(drawer(page)).toHaveCount(0);

		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await expect(field).toHaveValue('Draft name');
		expect(await historyLength(page)).toBe(before);
	});
});
