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
			await route.fulfill({ json: { data: ROLES, nextCursor: null } });
		},
	);
	const role = `${API_BASE_URL}/staff/tenants/${TENANT_ID}/roles/${roleId(30)}`;
	await page.route(role, async (route) => {
		await route.fulfill({ json: { role: ROLES[30] } });
	});
	await page.route(`${role}/permissions`, async (route) => {
		await route.fulfill({ json: { permissionKeys: [] } });
	});
};

const shell = (page: Page) => page.getByRole('main');

const scrollShellTo = async (page: Page, top: number) => {
	await shell(page).evaluate((element, y) => {
		element.scrollTop = y;
	}, top);
	await expectShellAt(page, top);
};

const expectShellAt = async (page: Page, top: number) => {
	await expect
		.poll(() => shell(page).evaluate((element) => element.scrollTop))
		.toBe(top);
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
				const top = await shell(page).evaluate((element) => element.scrollTop);
				expect(top).toBeGreaterThan(200);

				await page.getByTestId(`staff-tenant-role-edit-${roleId(30)}`).click();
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
