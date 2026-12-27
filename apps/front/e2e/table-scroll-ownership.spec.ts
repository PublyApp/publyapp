import { expect, test, type Page } from '@playwright/test';
import { tableScrollProblems } from '@radandevist/radan-ui/qa';

import {
	API_BASE_URL,
	getSessionTokenFromBrowser,
	isApiPath,
} from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

const TENANT_ID = '0197b8f0-3333-7ccc-8ccc-cccccccccccc';

/** More rows than fit in a viewport-height table card, so the table's own
 * scroll container actually overflows. */
const SEEDED_USER_ROWS = Array.from({ length: 40 }, (_, index) => ({
	id: `0197b8f0-4444-7ccc-8ccc-${String(index).padStart(12, '0')}`,
	userAccountId: `0197b8f0-5555-7ccc-8ccc-${String(index).padStart(12, '0')}`,
	email: `user-${index}@example.com`,
	firstName: `User`,
	lastName: `${index}`,
	avatarUrl: null,
	status: 'Active',
	level: 'Admin',
}));

const mockTenantUsers = async (page: Page) => {
	await page.route(`**/staff/tenants/**`, async (route) => {
		const request = route.request();
		const url = request.url();

		if (
			request.method() === 'GET' &&
			isApiPath(url, `/staff/tenants/${TENANT_ID}`)
		) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					tenantId: TENANT_ID,
					name: 'Acme Corporation',
					code: 'ACME',
					status: 'Active',
					usersCount: SEEDED_USER_ROWS.length,
					maxUsers: 100,
					ownersCount: 2,
					pendingInvitationsCount: 4,
					expiringSoonInvitationsCount: 2,
					rolesCount: 6,
					logoUrl: null,
					createdAt: '2026-07-01T09:00:00Z',
					updatedAt: '2026-07-02T10:00:00Z',
				}),
			});
			return;
		}

		if (
			request.method() === 'GET' &&
			isApiPath(url, `/staff/tenants/${TENANT_ID}/users`)
		) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ data: SEEDED_USER_ROWS, nextCursor: null }),
			});
			return;
		}

		await route.fallback();
	});
};

// The `DataTable` screens are not on the library's table yet: the tenant Users tab
// still owns its scroll. Its test leaves with the move, its page joins the list below.
test.describe(
	'tenant Users tab: the table owns its scroll, not the page',
	{ tag: ['@shell', '@806'] },
	() => {
		test('the app shell body does not scroll while the table body does', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			await mockTenantUsers(page);

			await page.goto(`/staff/tenants/${TENANT_ID}/users`);
			await expect(page.getByTestId('staff-tenant-users-page')).toBeVisible();
			await expect(
				page.getByTestId('staff-tenant-users-table-rows'),
			).toBeVisible();

			// `.app-shell-main` is the shell's real scroll container (the document
			// itself never scrolls — the frame is `md:h-dvh md:overflow-clip`).
			// It must stay bounded to the viewport: scrollHeight === clientHeight.
			const shellMainOverflow = await page
				.locator('.app-shell-main')
				.evaluate((element) => element.scrollHeight - element.clientHeight);
			expect(shellMainOverflow).toBeLessThanOrEqual(1);

			// The table's own internal scroll container (`[data-slot="table-
			// container"]`, rendered by the shared `Table` primitive) must overflow
			// instead — that's where the 40 seeded rows actually scroll.
			const tableContainerOverflow = await page
				.locator(
					'[data-testid="staff-tenant-users-table-card"] [data-slot="table-container"]',
				)
				.evaluate((element) => element.scrollHeight - element.clientHeight);
			expect(tableContainerOverflow).toBeGreaterThan(0);

			// The toolbar and cursor footer stay pinned in view while rows scroll.
			// The default ratio is 0 (one visible pixel passes) — ratio: 1 requires
			// the whole element to be in the viewport (review-r1-tests.md F25).
			await expect(
				page.getByTestId('staff-tenant-users-table-toolbar'),
			).toBeInViewport({ ratio: 1 });
			await expect(
				page.getByTestId('staff-tenant-users-table-footer'),
			).toBeInViewport({ ratio: 1 });
		});
	},
);

/** More rows than a 720 px screen holds, so the page has to scroll. */
const ROWS = 40;
const listIds = (tag: string) => (index: number) =>
	`0197b8f0-${tag}-7ccc-8ccc-${String(index).padStart(12, '0')}`;
const many = <T>(make: (index: number, id: string) => T, tag: string): T[] =>
	Array.from({ length: ROWS }, (_, index) => make(index, listIds(tag)(index)));
const dated = '2026-08-26T08:00:00Z';

/** The staff list pages built on `ListPage`: the page scrolls, never the table
 * (radan-ui docs/rules/table-scroll.md). A new list page joins this list in its
 * own pull request. `api` is the list endpoint the page asks; `body` the rows. */
type ListScreen = {
	name: string;
	path: string;
	api: string;
	testId: string;
	body: () => Record<string, unknown>;
};

const LIST_SCREENS: ListScreen[] = [
	{
		name: 'organisations',
		path: '/staff/tenants',
		api: '/staff/tenants',
		testId: 'staff-tenants-table',
		body: () => ({
			data: many(
				(index, id) => ({
					id,
					name: `Organisation ${index}`,
					status: 'Active',
					usersCount: index,
					maxUsers: 50,
				}),
				'a001',
			),
			nextCursor: null,
		}),
	},
	{
		name: 'staff members',
		path: '/staff/staff-users',
		api: '/staff/users',
		testId: 'staff-users-table',
		body: () => ({
			data: many(
				(index, id) => ({
					id,
					email: `member-${index}@example.com`,
					firstName: 'Member',
					lastName: `${index}`,
					avatarUrl: null,
					status: 'Active',
					isFullAccess: false,
					roles: [],
					openSessions: 0,
					lastSignInAt: dated,
					invitedByName: null,
					createdAt: dated,
				}),
				'a002',
			),
			nextCursor: null,
		}),
	},
	{
		name: 'roles',
		path: '/staff/roles',
		api: '/staff/roles',
		testId: 'staff-roles-table',
		body: () => ({
			data: many(
				(index, id) => ({
					id,
					name: `Role ${index}`,
					description: null,
					userAccountCount: index,
				}),
				'a003',
			),
			nextCursor: null,
		}),
	},
	{
		name: 'invitations',
		path: '/staff/invitations',
		api: '/staff/invitations',
		testId: 'staff-invitations-table',
		body: () => ({
			data: many(
				(index, id) => ({
					id,
					email: `invited-${index}@example.com`,
					roleName: 'Admins',
					status: 'Pending',
					expiresAt: '2026-12-31T12:00:00Z',
					acceptedAt: null,
					createdAt: dated,
					invitedByName: 'Owner User',
				}),
				'a004',
			),
			nextCursor: null,
		}),
	},
	{
		name: 'jobs queue',
		path: '/staff/jobs',
		api: '/staff/jobs/queue',
		testId: 'staff-jobs-queue-table',
		body: () => ({
			data: many(
				(index, id) => ({
					id,
					jobType: 'SendWelcomeEmail',
					status: 'queued',
					priority: 1,
					attempts: index % 5,
					maxAttempts: 5,
					nextAttemptAt: null,
					lockedBy: null,
					lastError: null,
					tenantId: null,
					createdAt: dated,
					updatedAt: dated,
				}),
				'a005',
			),
			nextCursor: null,
		}),
	},
	{
		name: 'jobs dead-letter',
		path: '/staff/jobs/dead-letter',
		api: '/staff/jobs/dead-letter',
		testId: 'staff-jobs-dead-letter-table',
		body: () => ({
			data: many(
				(index, id) => ({
					id,
					originalJobId: listIds('b005')(index),
					jobType: 'SendWelcomeEmail',
					attempts: 3,
					externalStateStatus: 1,
					tenantId: null,
					lastError: null,
					requeuedAsJobId: null,
					requeuedAt: null,
					triagedAt: null,
					failedAt: dated,
					createdAt: dated,
				}),
				'a006',
			),
			nextCursor: null,
		}),
	},
	{
		name: 'jobs system',
		path: '/staff/jobs/system-jobs',
		api: '/staff/jobs/system-jobs',
		testId: 'staff-jobs-system-table',
		body: () => ({
			data: many(
				(index, id) => ({
					id,
					jobKey: `retention-sweep-${index}`,
					cronExpression: '*/15 * * * *',
					isEnabled: true,
					lastEnqueuedAt: dated,
					updatedAt: dated,
				}),
				'a007',
			),
			nextCursor: null,
		}),
	},
];

const mockList = async (page: Page, api: string, body: unknown) => {
	await page.route(`**${api}**`, async (route) => {
		const request = route.request();
		if (request.method() === 'GET' && isApiPath(request.url(), api)) {
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(body),
			});
			return;
		}
		await route.fallback();
	});
};

/** The page scrolls the shell; the toolbar and the pager stay in view in the middle of it. */
const expectPinnedInTheMiddle = async (page: Page, testId: string) => {
	await page
		.locator('.app-shell-main')
		.evaluate((main) => main.scrollTo({ top: main.scrollHeight / 2 }));
	await expect(page.getByTestId(`${testId}-toolbar`)).toBeInViewport({
		ratio: 1,
	});
	await expect(page.getByTestId(`${testId}-footer`)).toBeInViewport({
		ratio: 1,
	});
};

const openList = async (page: Page, screen: ListScreen) => {
	await loginAsStaffAdmin(page);
	await mockList(page, screen.api, screen.body());
	await page.goto(screen.path);
	await expect(page.getByTestId(`${screen.testId}-footer`)).toBeVisible({
		timeout: 60_000,
	});
};

/** The gap between the focused row and what is pinned above (the header) and below (the totals). */
const clearanceOfFocus = (page: Page) =>
	page.evaluate(() => {
		const active = document.activeElement;
		const head = document.querySelector('[data-pinned-head]');
		const foot = document.querySelector('[data-pinned-foot]');
		if (!active || !head || !foot) {
			return null;
		}
		const row = active.getBoundingClientRect();
		const margin = getComputedStyle(active);
		return {
			top: row.top - head.getBoundingClientRect().bottom,
			bottom: foot.getBoundingClientRect().top - row.bottom,
			marginTop: Number.parseFloat(margin.scrollMarginTop),
			marginBottom: Number.parseFloat(margin.scrollMarginBottom),
		};
	});

const expectFocusClear = async (page: Page, screen: ListScreen) => {
	await openList(page, screen);
	const rows = page.getByTestId(`${screen.testId}-rows`).locator('tbody tr');
	for (const index of [ROWS - 3, 4]) {
		await rows.nth(index).focus();
		await expect
			.poll(async () => {
				const clear = await clearanceOfFocus(page);
				// The scroll margins keep a focused row clear of what is pinned:
				// the toolbar + header above, the totals + pager below.
				return (
					clear !== null &&
					clear.top >= -1 &&
					clear.bottom >= -1 &&
					clear.marginTop >= 88 &&
					clear.marginBottom >= 112
				);
			})
			.toBe(true);
	}
};

/** Two pages of the list: the second one has other names. */
const mockTwoPages = (page: Page, screen: ListScreen) =>
	page.route(`**${screen.api}**`, async (route) => {
		const request = route.request();
		if (request.method() !== 'GET' || !isApiPath(request.url(), screen.api)) {
			await route.fallback();
			return;
		}
		const second = new URL(request.url()).searchParams.has('cursor');
		const body = screen.body() as { data: { id: string; name: string }[] };
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				data: second
					? body.data.map((row) => ({
							...row,
							id: row.id.replace('0197b8f0', '0197b8f1'),
							name: `Next ${row.name}`,
						}))
					: body.data,
				nextCursor: second ? null : 'page-two',
			}),
		});
	});

const expectNextPageAtTop = async (page: Page, screen: ListScreen) => {
	await loginAsStaffAdmin(page);
	await mockTwoPages(page, screen);
	await page.goto(screen.path);
	const footer = page.getByTestId(`${screen.testId}-footer`);
	await expect(footer).toBeVisible({ timeout: 60_000 });
	const main = page.locator('.app-shell-main');
	await main.evaluate((box) => box.scrollTo({ top: box.scrollHeight }));
	await expect
		.poll(() => main.evaluate((box) => box.scrollTop))
		.toBeGreaterThan(300);

	await footer.getByRole('button', { name: /next/i }).click();
	await expect(
		page.getByRole('link', { name: 'Next Organisation 0' }),
	).toBeInViewport({
		timeout: 30_000,
	});
	await expect(page.getByTestId(`${screen.testId}-toolbar`)).toBeInViewport({
		ratio: 1,
	});
};

/** A short list (none or three rows) fits the page: no scroll of its own beyond a pixel or two. */
const expectShortListFits = async (
	page: Page,
	screen: ListScreen,
	count: number,
) => {
	await page.setViewportSize({ width: 1366, height: 768 });
	await loginAsStaffAdmin(page);
	const body = screen.body() as { data: unknown[] };
	await mockList(page, screen.api, {
		...body,
		data: body.data.slice(0, count),
	});
	await page.goto(screen.path);
	await expectPageFits(page);
};

const expectPageFits = async (page: Page) => {
	await expect(page.locator('[data-list-page]')).toBeVisible({
		timeout: 60_000,
	});
	await page.waitForLoadState('networkidle');
	const extra = await page
		.locator('.app-shell-main')
		.evaluate((box) => box.scrollHeight - box.clientHeight);
	expect(extra).toBeLessThanOrEqual(2);
};

/** An empty list on a short laptop screen: the whole message can be brought into view, under the header and above the pager. */
const expectEmptyMessageReadable = async (page: Page, screen: ListScreen) => {
	await page.setViewportSize({ width: 1366, height: 650 });
	await loginAsStaffAdmin(page);
	const body = screen.body() as { data: unknown[] };
	await mockList(page, screen.api, { ...body, data: [] });
	await page.goto(screen.path);
	const message = page.getByTestId(`${screen.testId}-empty`);
	await expect(message).toBeVisible({ timeout: 60_000 });
	const main = page.locator('.app-shell-main');
	await main.evaluate((box) => box.scrollTo({ top: box.scrollHeight }));
	await expect
		.poll(async () => {
			const room = await page.evaluate((id) => {
				const text = document.querySelector(`[data-testid="${id}-empty"]`);
				const head = document.querySelector('[data-pinned-head]');
				const pager = document.querySelector('[data-list-pager]');
				if (!text || !head || !pager) {
					return null;
				}
				const box = text.getBoundingClientRect();
				return {
					below: box.top - head.getBoundingClientRect().bottom,
					above: pager.getBoundingClientRect().top - box.bottom,
				};
			}, screen.testId);
			return room !== null && room.below >= -1 && room.above >= -1;
		})
		.toBe(true);
};

const expectRoleUsersList = async (page: Page, count = ROWS) => {
	await loginAsStaffAdmin(page);
	const token = await getSessionTokenFromBrowser(page, 'staff');
	const roles = await page.request.get(`${API_BASE_URL}/staff/roles`, {
		headers: token ? { 'X-Session-Token': token } : undefined,
	});
	const roleId = ((await roles.json()) as { data: { id: string }[] }).data[0]
		?.id;
	expect(roleId, 'a seeded staff role').toBeTruthy();
	await mockList(page, `/staff/roles/${roleId}/users`, {
		count,
		users: many(
			(index, id) => ({
				id,
				email: `holder-${index}@example.com`,
				firstName: 'Holder',
				lastName: `${index}`,
				avatarUrl: null,
				status: 'Active',
			}),
			'a008',
		).slice(0, count),
	});
	await page.goto(`/staff/roles/${roleId}/users`);
	if (count < ROWS) {
		await page.setViewportSize({ width: 1366, height: 768 });
		await expectPageFits(page);
		return;
	}
	await expect(page.getByTestId('staff-role-users-table-rows')).toBeVisible({
		timeout: 60_000,
	});

	expect(await tableScrollProblems(page)).toEqual([]);
	await expectPinnedInTheMiddle(page, 'staff-role-users-table');
};

test.describe(
	'staff list pages: the page scrolls, never the table',
	{ tag: ['@shell', '@2380'] },
	() => {
		test.use({ viewport: { width: 1280, height: 720 } });
		test.setTimeout(150_000);

		for (const screen of LIST_SCREENS) {
			test(screen.name, async ({ page }) => {
				await openList(page, screen);
				await expect(page.getByTestId(`${screen.testId}-rows`)).toBeVisible();

				expect(await tableScrollProblems(page)).toEqual([]);
				await expectPinnedInTheMiddle(page, screen.testId);
			});
		}

		for (const screen of LIST_SCREENS) {
			for (const count of [0, 3]) {
				test(`${screen.name} with ${count} rows does not scroll on its own`, ({
					page,
				}) => expectShortListFits(page, screen, count));
			}
		}

		for (const screen of LIST_SCREENS) {
			test(`${screen.name} empty: the message is readable on a short laptop screen`, ({
				page,
			}) => expectEmptyMessageReadable(page, screen));
		}

		test("a role's users", ({ page }) => expectRoleUsersList(page));

		for (const count of [0, 3]) {
			test(`a role's users with ${count} rows does not scroll on its own`, ({
				page,
			}) => expectRoleUsersList(page, count));
		}

		test('keyboard focus on a row is never under the toolbar, the header, the totals or the pager', ({
			page,
		}) => expectFocusClear(page, LIST_SCREENS[0]!));

		test('a new page of rows starts at the top of the list', ({ page }) =>
			expectNextPageAtTop(page, LIST_SCREENS[0]!));
	},
);
