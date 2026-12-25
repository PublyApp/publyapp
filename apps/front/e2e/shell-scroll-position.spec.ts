import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL, isApiPath } from './helpers/api';

const FIRST_RENDER_TIMEOUT = 15_000;
const EVENT_COUNT = 50;

const eventId = (index: number) =>
	`0197b8f0-3333-7ccc-8ccc-${String(index).padStart(12, '0')}`;

const EVENTS = Array.from({ length: EVENT_COUNT }, (_, index) => ({
	id: eventId(index),
	action: 'tenant.created',
	userName: `Person ${index}`,
	userEmail: `person-${index}@example.com`,
	ipAddress: '10.0.0.1',
	targetId: null,
	createdAt: '2026-08-26T08:00:00Z',
}));

/** Long enough for the details page to scroll on every screen. */
const DETAILS = JSON.stringify(
	Object.fromEntries(
		Array.from({ length: 80 }, (_, index) => [`field${index}`, index]),
	),
);

/** A long list (50 events), and a long details page for each event. */
const mockAuditLogs = async (page: Page, listDelay = () => 0) => {
	await page.route(`${API_BASE_URL}/staff/audit-logs**`, async (route) => {
		await new Promise((resolve) => setTimeout(resolve, listDelay()));
		await route.fulfill({ json: { data: EVENTS, nextCursor: null } });
	});
	await page.route(`${API_BASE_URL}/staff/audit-logs/**`, async (route) => {
		const isActions = isApiPath(
			route.request().url(),
			'/staff/audit-logs/actions',
		);
		await route.fulfill({
			json: isActions ? { actions: [] } : { ...EVENTS[0], details: DETAILS },
		});
	});
};

/** Two lists of the same shape. The filters fill the toolbar, so it has to move
 * sideways on a phone. */
const INVITATIONS = '/staff/invitations?status=pending%2Caccepted%2Cexpired';
const STAFF_USERS = '/staff/staff-users?status=active%2Csuspended';

const TENANT_ID = '0197b8f0-3333-7ccc-8ccc-cccccccccccc';

const roleId = (index: number) =>
	`0197b8f0-4444-7ccc-8ccc-${String(index).padStart(12, '0')}`;

const ROLES = Array.from({ length: 40 }, (_, index) => ({
	id: roleId(index),
	name: `Role ${index}`,
	description: 'Can publish tenant content.',
	icon: null,
	tone: null,
	isDefault: false,
	userAccountCount: 3,
	permissionsCount: 4,
}));

const mockTenantRoles = async (page: Page) => {
	await page.route(
		`${API_BASE_URL}/staff/tenants/${TENANT_ID}**`,
		async (route) => {
			await route.fulfill({
				json: {
					tenantId: TENANT_ID,
					name: 'Acme Corporation',
					code: 'ACME',
					status: 'Active',
					createdAt: '2026-07-01T09:00:00Z',
				},
			});
		},
	);
	await page.route(
		`${API_BASE_URL}/staff/tenants/${TENANT_ID}/roles**`,
		async (route) => {
			const { pathname } = new URL(route.request().url());
			if (pathname.endsWith('/permissions')) {
				await route.fulfill({ json: { permissionKeys: [] } });
				return;
			}
			if (pathname.endsWith(roleId(30))) {
				await route.fulfill({ json: { role: ROLES[30] } });
				return;
			}
			await route.fulfill({ json: { data: ROLES, nextCursor: null } });
		},
	);
};

const shell = (page: Page) => page.getByRole('main');

/** What scrolls the page: the main area from md, the window on a phone. */
const scrollTopOfPage = (page: Page) =>
	shell(page).evaluate((element) =>
		getComputedStyle(element).overflowY === 'visible'
			? (document.scrollingElement?.scrollTop ?? 0)
			: element.scrollTop,
	);

const scrollShellTo = async (page: Page, top: number) => {
	await shell(page).evaluate((element, y) => {
		const scroller =
			getComputedStyle(element).overflowY === 'visible'
				? document.scrollingElement
				: element;
		if (scroller) {
			scroller.scrollTop = y;
		}
	}, top);
	await expectShellAt(page, top);
};

const expectShellAt = async (page: Page, top: number) => {
	await expect.poll(() => scrollTopOfPage(page)).toBe(top);
};

/** `click()` scrolls its target into view first; this one does not. */
const clickInPlace = async (page: Page, selector: string) => {
	await shell(page)
		.locator(selector)
		.evaluate((element: HTMLElement) => element.click());
};

const openList = async (page: Page) => {
	await page.goto('/staff/audit-logs');
	await expect(page.locator('[data-history-event]')).toHaveCount(EVENT_COUNT, {
		timeout: FIRST_RENDER_TIMEOUT,
	});
};

const openEvent = async (page: Page) => {
	await clickInPlace(page, `[data-history-event="${eventId(30)}"] button`);
	await expect(page.getByText('field79')).toBeAttached({
		timeout: FIRST_RENDER_TIMEOUT,
	});
};

/** Opens a page as a link does, wherever its link is on this screen size. The
 * router finds a history entry again by its key. */
const openPath = async (page: Page, path: string) => {
	await page.evaluate((to) => {
		const key = crypto.randomUUID();
		window.history.pushState({ key, __TSR_key: key }, '', to);
	}, path);
};

const expectListReady = async (page: Page, testId: string) => {
	await expect(page.getByTestId(`${testId}-toolbar`)).toBeVisible({
		timeout: FIRST_RENDER_TIMEOUT,
	});
	await expect(shell(page).locator('[aria-busy="true"]')).toHaveCount(0);
	await expect(shell(page).locator('.animate-pulse')).toHaveCount(0);
};

/** Every box of the shell that is not at its start, by its scroll name. */
const movedBoxes = (page: Page) =>
	shell(page).evaluate((element) =>
		[
			...(document.scrollingElement ? [document.scrollingElement] : []),
			element,
			...element.querySelectorAll('*'),
		]
			.filter((box) => box.scrollLeft !== 0 || box.scrollTop !== 0)
			.map(
				(box) =>
					box.getAttribute('data-scroll-restoration-id') ??
					box.getAttribute('class'),
			),
	);

/** Pushes every box of the shell as far as it goes sideways. */
const scrollSideways = async (page: Page) => {
	await shell(page).evaluate((element) => {
		for (const box of element.querySelectorAll('*')) {
			if (['auto', 'scroll'].includes(getComputedStyle(box).overflowX)) {
				box.scrollLeft = 10_000;
			}
		}
	});
	// The header and the totals follow the rows on the next scroll event.
	await page.waitForTimeout(300);

	return movedBoxes(page);
};

for (const [device, viewport] of [
	['a computer', { width: 1280, height: 720 }],
	['a phone', { width: 390, height: 844 }],
] as const) {
	test.describe(
		`the scroll position of the shell on ${device}`,
		{ tag: ['@shell', '@3013'] },
		() => {
			test.use({ viewport });

			test('a new page opens at its top, Back and Forward return to the place left', async ({
				page,
			}) => {
				await mockAuditLogs(page);
				await openList(page);
				await scrollShellTo(page, 900);

				await openEvent(page);
				await expectShellAt(page, 0);
				await scrollShellTo(page, 100);

				await page.goBack();
				await expectShellAt(page, 900);

				await page.goForward();
				await expectShellAt(page, 100);

				// A link to the list is a new visit, unlike Back.
				await clickInPlace(page, 'a.publy-back-link');
				await expect(page).toHaveURL(/\/staff\/audit-logs$/);
				await expect(page.locator('[data-history-event]')).toHaveCount(
					EVENT_COUNT,
				);
				await expectShellAt(page, 0);
			});

			test('Back waits for the rows to load before it returns to the place left', async ({
				page,
			}) => {
				let delay = 0;
				await page.clock.install();
				await mockAuditLogs(page, () => delay);
				await openList(page);
				await scrollShellTo(page, 900);
				await openEvent(page);

				// Long enough for the list to leave the query cache.
				await page.clock.fastForward('10:00');
				delay = 1_000;
				await page.goBack();

				await expect(page.locator('[data-history-event]')).toHaveCount(0);
				await expect(page.locator('[data-history-event]')).toHaveCount(
					EVENT_COUNT,
				);
				await expectShellAt(page, 900);
			});

			test('a list scrolled sideways does not shift the next one', async ({
				page,
			}) => {
				// The second list must be in the cache, so its table is there at once.
				await page.goto(INVITATIONS);
				await expectListReady(page, 'staff-invitations-table');
				await openPath(page, STAFF_USERS);
				await expectListReady(page, 'staff-users-table');

				const moved = await scrollSideways(page);
				expect(moved).not.toEqual([]);
				await openPath(page, INVITATIONS);
				await expectListReady(page, 'staff-invitations-table');
				expect(await movedBoxes(page)).toEqual([]);

				await page.goBack();
				await expectListReady(page, 'staff-users-table');
				await expect.poll(() => movedBoxes(page)).toEqual(moved);
			});

			test('a search does not move the page', async ({ page }) => {
				await mockAuditLogs(page);
				await openList(page);
				await scrollShellTo(page, 900);
				await page.getByTestId('staff-audit-logs-search').fill('Person');
				await expect(page).toHaveURL(/q=Person/);
				await expect(page.locator('[data-history-event]')).toHaveCount(
					EVENT_COUNT,
				);
				await expectShellAt(page, 900);
			});

			test('a drawer does not move the page, opened or closed by Back', async ({
				page,
			}) => {
				await mockTenantRoles(page);
				await page.goto(`/staff/tenants/${TENANT_ID}/roles`);
				const card = page.getByTestId(`staff-tenant-role-card-${roleId(30)}`);
				await expect(card).toBeVisible({ timeout: FIRST_RENDER_TIMEOUT });
				await card.scrollIntoViewIfNeeded();
				await card.getByRole('button', { name: /Actions for/i }).click();
				const top = await scrollTopOfPage(page);
				expect(top).toBeGreaterThan(200);

				// The menu is a fixed popup: `click()` would scroll the window to it
				// (the window is the scroller on a phone) and hide what we measure.
				await page
					.getByTestId(`staff-tenant-role-edit-${roleId(30)}`)
					.evaluate((element: HTMLElement) => element.click());
				await expect(
					page.getByTestId('role-edit-details-drawer'),
				).toBeVisible();
				await expectShellAt(page, top);

				await page.goBack();
				await expect(page.getByTestId('role-edit-details-drawer')).toHaveCount(
					0,
				);
				await expectShellAt(page, top);
			});
		},
	);
}
