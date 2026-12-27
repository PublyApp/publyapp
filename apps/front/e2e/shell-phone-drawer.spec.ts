import {
	expect,
	test,
	type CDPSession,
	type Locator,
	type Page,
} from '@playwright/test';

import {
	loginAsStaffAdmin,
	loginAsTenantUser,
	setLocaleCookie,
	TENANT_ADMIN_CREDENTIALS,
} from './helpers/login';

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
		await expect.poll(() => reach(page)).toBeGreaterThan(200);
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

	test('a detail page opened by its address in a new tab goes to the parent list', async ({
		page,
	}) => {
		await openDetail(page);
		const fresh = await page.context().newPage();
		await fresh.goto(page.url());
		const arrow = backArrow(fresh);
		await expect(arrow).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });

		await arrow.tap();

		await expect(fresh).toHaveURL(/\/staff\/tenants$/);
	});

	test('after a reload the arrow still returns to the filtered list', async ({
		page,
	}) => {
		const arrow = await openDetail(page);
		await page.reload();
		await expect(arrow).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });

		await arrow.tap();

		await expect(page).toHaveURL(/\/staff\/tenants\?q=Acme\+Corporation/);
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

const backArrow = (page: Page) => page.getByRole('button', { name: 'Back' });

/** Every link of the open drawer shows its whole name: nothing is cut. */
const namesAreWhole = (dialog: Locator) =>
	dialog.locator('a').evaluateAll((links) =>
		links.flatMap((link) => {
			const cut = [...link.querySelectorAll('span')].some(
				(span) => span.scrollWidth > span.clientWidth,
			);

			return cut ? [link.getAttribute('href')] : [];
		}),
	);

test.describe('phone drawer, one way back @shell @3043', () => {
	test.beforeEach(async ({ page }) => {
		await loginAsStaffAdmin(page);
	});

	test('filtered list, record, tab, arrow, arrow: the list keeps its filter', async ({
		page,
	}) => {
		await openDetail(page);
		await page.getByRole('tab', { name: 'Roles' }).tap();
		await expect(page).toHaveURL(/\/staff\/tenants\/[0-9a-f-]{36}\/roles/);

		await backArrow(page).tap();
		await expect(page).toHaveURL(/\/staff\/tenants\/[0-9a-f-]{36}$/);
		// The arrow ignores a second tap within 800 ms.
		await page.waitForTimeout(900);
		await backArrow(page).tap();

		await expect(page).toHaveURL(/\/staff\/tenants\?q=Acme\+Corporation/);
	});

	test('the filtered list opened from the drawer, record, arrow: the filter is kept', async ({
		page,
	}) => {
		await page.goto('/staff/tenants');
		await expect(menuButton(page)).toBeVisible({
			timeout: FIRST_RENDER_TIMEOUT,
		});
		await menuButton(page).tap();
		await drawer(page).getByRole('link', { name: 'Active', exact: true }).tap();
		await expect(page).toHaveURL(/\/staff\/tenants\?status=active/);
		const link = page.getByRole('link', { name: 'Acme Corporation' }).first();
		await expect(link).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
		await link.tap();
		await page.waitForURL(/\/staff\/tenants\/[0-9a-f-]{36}$/);

		await backArrow(page).tap();

		await expect(page).toHaveURL(/\/staff\/tenants\?status=active/);
	});

	test('list, record, edit, save, arrow: the list keeps its filter', async ({
		page,
	}) => {
		await openDetail(page);
		await page.getByRole('link', { name: 'Edit', exact: true }).first().tap();
		const email = page.getByRole('textbox', { name: 'Billing email' });
		await expect(email).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
		await email.fill(`phone-${Date.now()}@example.com`);
		await page.getByRole('button', { name: 'Save changes' }).tap();
		await expect(page).toHaveURL(/\/staff\/tenants\/[0-9a-f-]{36}$/);

		await expect(
			page.getByText('Organization updated successfully'),
		).toBeVisible();
		await backArrow(page).tap();

		await expect(page).toHaveURL(/\/staff\/tenants\?q=Acme\+Corporation/);
	});

	test('the success message hides while the drawer is open and shows again once it is closed', async ({
		page,
	}) => {
		await openDetail(page);
		await page.getByRole('link', { name: 'Edit', exact: true }).first().tap();
		const email = page.getByRole('textbox', { name: 'Billing email' });
		await expect(email).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
		await email.fill(`phone-${Date.now()}@example.com`);
		await page.getByRole('button', { name: 'Save changes' }).tap();
		const message = page.getByText('Organization updated successfully');
		await expect(message).toBeVisible();
		// Pointing at the message holds it (it does not run out meanwhile).
		await message.hover();

		await page.getByTestId('app-shell-detail-menu').tap();
		await expect(drawer(page)).toBeVisible();
		await expect(message).toBeHidden();
		// The first entry of the drawer is the element under its own centre.
		const entry = drawer(page).getByRole('link').first();
		await expect(entry).toBeVisible();
		await expect
			.poll(() =>
				entry.evaluate((link) => {
					const box = link.getBoundingClientRect();
					const hit = document.elementFromPoint(
						box.x + box.width / 2,
						box.y + box.height / 2,
					);

					return link.contains(hit);
				}),
			)
			.toBe(true);

		await page.keyboard.press('Escape');
		await expect(drawer(page)).toHaveCount(0);
		await expect(message).toBeVisible();
	});

	test('an error message stays visible while the drawer is open', async ({
		page,
	}) => {
		await openDetail(page);
		await page.getByRole('link', { name: 'Edit', exact: true }).first().tap();
		const email = page.getByRole('textbox', { name: 'Billing email' });
		await expect(email).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
		await email.fill(`phone-${Date.now()}@example.com`);
		// The save is refused by the server.
		await page.route('**/staff/tenants/**', (route) =>
			route.request().method() !== 'GET' &&
			/\/staff\/tenants\/[0-9a-f-]{36}$/.test(
				new URL(route.request().url()).pathname,
			)
				? route.fulfill({
						status: 500,
						contentType: 'application/problem+json',
						body: JSON.stringify({ status: 500, title: 'Server error' }),
					})
				: route.fallback(),
		);
		await page.getByRole('button', { name: 'Save changes' }).tap();
		const error = page.locator('[data-sonner-toast][data-type="error"]');
		await expect(error).toBeVisible();
		await error.hover();

		await page.getByTestId('app-shell-detail-menu').tap();
		await expect(drawer(page)).toBeVisible();
		await expect(error).toBeVisible();
	});

	for (const width of [320, 390, 700]) {
		test(`the success message covers no button of the top bar at ${width} px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 844 });
			await openDetail(page);
			await page.getByRole('link', { name: 'Edit', exact: true }).first().tap();
			const email = page.getByRole('textbox', { name: 'Billing email' });
			await expect(email).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
			await email.fill(`phone-${Date.now()}@example.com`);
			await page.getByRole('button', { name: 'Save changes' }).tap();
			const message = page.getByText('Organization updated successfully');
			await expect(message).toBeVisible();
			// The message slides in: look once it has settled.
			await expect
				.poll(
					async () => {
						const toast = await page
							.locator('[data-sonner-toast]')
							.first()
							.boundingBox();
						const covered: (string | null)[] = [];
						for (const button of await page
							.locator('header button:visible')
							.all()) {
							const box = await button.boundingBox();
							if (
								toast !== null &&
								box !== null &&
								box.x < toast.x + toast.width &&
								box.x + box.width > toast.x &&
								box.y < toast.y + toast.height &&
								box.y + box.height > toast.y
							) {
								covered.push(await button.getAttribute('aria-label'));
							}
						}

						return covered;
					},
					{ timeout: 5000 },
				)
				.toEqual([]);
		});
	}

	test('a record has one way back on a phone: the arrow, not a link in the page', async ({
		page,
	}) => {
		await openDetail(page);
		await expect(backArrow(page)).toBeVisible();
		await expect(page.locator('a.publy-back-link:visible')).toHaveCount(0);
		await page.setViewportSize({ width: 1280, height: 900 });
		await expect(page.locator('a.publy-back-link:visible')).not.toHaveCount(0);
	});

	test('at 320 px the staff drawer names every entry and cuts no French name', async ({
		page,
	}) => {
		await setLocaleCookie(page, 'fr');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/staff/tenants');
		await expect(
			page.getByRole('button', { name: /menu de navigation/ }),
		).toBeVisible({
			timeout: FIRST_RENDER_TIMEOUT,
		});
		await page.getByRole('button', { name: /menu de navigation/ }).tap();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByText('Tableau de bord')).toBeVisible();
		await expect(dialog.getByText('Organisations').first()).toBeVisible();
		await expect(dialog.getByText('Suspendues')).toBeVisible();

		expect(await namesAreWhole(dialog)).toEqual([]);
	});
});

test.describe('phone drawer in an organisation @shell @3043', () => {
	// Own session: not the staff admin the project signs in by default.
	test.use({ storageState: { cookies: [], origins: [] } });

	test('the drawer is a readable list of names at 320 px', async ({ page }) => {
		await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
		await setLocaleCookie(page, 'fr');
		await page.setViewportSize({ width: 320, height: 640 });
		await page.goto('/tenant/posts');
		const menu = page.getByRole('button', { name: /menu de navigation/ });
		await expect(menu).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
		await menu.tap();
		const dialog = page.getByRole('dialog');

		await expect(
			dialog.getByRole('link', { name: 'Publications' }),
		).toContainText('Publications');
		const links = dialog.locator('[data-rail-item]');
		expect(await links.count()).toBeGreaterThan(2);
		for (const link of await links.all()) {
			await expect(link).not.toHaveText('');
		}
		expect(await namesAreWhole(dialog)).toEqual([]);
	});
});
