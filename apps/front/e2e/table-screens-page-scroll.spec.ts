import { expect, test, type Page } from '@playwright/test';
import { tableScrollProblems } from '@radandevist/radan-ui/qa';

import {
	API_BASE_URL,
	getSessionTokenFromBrowser,
	isApiPath,
} from './helpers/api';
import {
	TENANT_ADMIN_CREDENTIALS,
	loginAsStaffAdmin,
	loginAsTenantUser,
} from './helpers/login';
import { tableList, type ListKey } from './helpers/table-lists';

/**
 * The twelve `DataTable` screens, one guard: the page scrolls and the table
 * only sideways; at the end of the scroll the last row is above the pager; and
 * an arrow key never leaves the focused cell under the header or the pager.
 * The lists are mocked with cheap rows (one template each, made from the API's
 * own schema); the pages around them are the real ones.
 */
const ROWS = 40;

type Screen = {
	name: string;
	who: 'staff' | 'tenant';
	list: ListKey;
	/** The list endpoint, and the page that asks for it. */
	api: (ids: Ids) => string;
	path: (ids: Ids) => string;
	/** A table inside a card: its page buttons stay in the card, nothing is pinned to the page edge. */
	inCard?: true;
};
type Ids = { tenantId: string; userId: string; roleId: string };

const SCREENS: Screen[] = [
	{
		name: 'tenant users',
		who: 'staff',
		list: 'users',
		api: (ids) => `/staff/tenants/${ids.tenantId}/users`,
		path: (ids) => `/staff/tenants/${ids.tenantId}/users`,
	},
	{
		name: 'tenant invitations',
		who: 'staff',
		list: 'invitations',
		api: (ids) => `/staff/tenants/${ids.tenantId}/invitations`,
		path: (ids) => `/staff/tenants/${ids.tenantId}/invitations`,
	},
	{
		name: 'tenant activity',
		who: 'staff',
		list: 'activity',
		api: (ids) => `/staff/tenants/${ids.tenantId}/activity`,
		path: (ids) => `/staff/tenants/${ids.tenantId}/activity`,
	},
	{
		name: 'tenant roles, table view',
		who: 'staff',
		list: 'roles',
		api: (ids) => `/staff/tenants/${ids.tenantId}/roles`,
		path: (ids) => `/staff/tenants/${ids.tenantId}/roles?view=table`,
	},
	{
		name: "a role's members",
		who: 'staff',
		list: 'roleMembers',
		api: (ids) => `/staff/tenants/${ids.tenantId}/roles/${ids.roleId}/users`,
		path: (ids) => `/staff/tenants/${ids.tenantId}/roles/${ids.roleId}/members`,
	},
	{
		name: "a person's organisations",
		who: 'staff',
		list: 'orgs',
		api: (ids) => `/staff/tenant-users/${ids.userId}/companies`,
		path: (ids) => `/staff/tenant-users/details/${ids.userId}/organizations`,
	},
	{
		name: 'drafts',
		who: 'tenant',
		list: 'drafts',
		api: () => '/posts',
		path: () => '/tenant/posts/drafts',
	},
	{
		name: 'history',
		who: 'tenant',
		list: 'history',
		api: () => '/publishing/publications',
		path: () => '/tenant/posts/history',
	},
	{
		name: 'queue',
		who: 'tenant',
		list: 'queue',
		api: () => '/posts/publications',
		path: () => '/tenant/posts/queue',
	},
	{
		name: 'settings members',
		inCard: true,
		who: 'tenant',
		list: 'members',
		api: () => '/users',
		path: () => '/tenant/settings/members',
	},
	{
		name: 'settings roles',
		inCard: true,
		who: 'tenant',
		list: 'troles',
		api: () => '/roles',
		path: () => '/tenant/settings/roles',
	},
	{
		name: 'settings integrations',
		inCard: true,
		who: 'tenant',
		list: 'integrations',
		api: () => '/social-accounts',
		path: () => '/tenant/settings/integrations',
	},
];

const staffIds = async (page: Page): Promise<Ids> => {
	const token = await getSessionTokenFromBrowser(page, 'staff');
	const headers = { 'X-Session-Token': token ?? '' };
	const get = async <T>(path: string) =>
		(await (
			await page.request.get(`${API_BASE_URL}${path}`, { headers })
		).json()) as T;
	const tenants = await get<{ data: { id: string; code: string }[] }>(
		'/staff/tenants?q=acme-corp&limit=5',
	);
	const tenantId = tenants.data.find((t) => t.code === 'acme-corp')?.id ?? '';
	const users = await get<{ data: { id: string }[] }>(
		`/staff/tenants/${tenantId}/users?limit=5`,
	);
	const roles = await get<{ data: { id: string }[] }>(
		`/staff/tenants/${tenantId}/roles?limit=5`,
	);
	return {
		tenantId,
		userId: users.data[0]?.id ?? '',
		roleId: roles.data[0]?.id ?? '',
	};
};

const login = async (page: Page, who: Screen['who']): Promise<Ids> => {
	if (who === 'tenant') {
		await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
		return { tenantId: '', userId: '', roleId: '' };
	}
	await loginAsStaffAdmin(page);
	return staffIds(page);
};

const ROW_SELECTOR = '[data-data-table] tbody tr[data-slot="table-row"]';

/** What the keyboard can hide: the focused cell against the header above and the pager below. */
const clearanceOfFocus = (page: Page) =>
	page.evaluate(async () => {
		const main = document.querySelector('.app-shell-main') as HTMLElement;
		let last = -1;
		while (last !== main.scrollTop) {
			last = main.scrollTop;
			await new Promise((resolve) => setTimeout(resolve, 60));
		}
		const cell = document.activeElement?.getBoundingClientRect();
		const head = document.querySelector('[data-pinned-head]');
		const pager = document.querySelector('[data-list-pager]');
		return {
			isCell: document.activeElement?.matches('td[role="gridcell"]') ?? false,
			above: cell && head ? cell.top - head.getBoundingClientRect().bottom : 0,
			below:
				cell && pager ? pager.getBoundingClientRect().top - cell.bottom : 0,
		};
	});

const mockList = async (page: Page, api: string, body: unknown) => {
	await page.route(`**${api}**`, async (route) => {
		if (
			route.request().method() !== 'GET' ||
			!isApiPath(route.request().url(), api)
		) {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(body),
		});
	});
};

/** At the end of the scroll the last row is above the pager, not under it. */
const expectLastRowClearOfPager = async (page: Page) => {
	await page
		.locator('.app-shell-main')
		.evaluate((box) => box.scrollTo({ top: box.scrollHeight }));
	const gap = await page.evaluate((selector) => {
		const rowBoxes = document.querySelectorAll(selector);
		const last = rowBoxes[rowBoxes.length - 1]!.getBoundingClientRect();
		const pager = document.querySelector('[data-list-pager]');
		return pager ? pager.getBoundingClientRect().top - last.bottom : 0;
	}, ROW_SELECTOR);
	expect(gap, 'gap between the last row and the pager').toBeGreaterThanOrEqual(
		-1,
	);
};

/** The arrow keys, down the list and back up. */
const expectArrowKeysStayClear = async (page: Page) => {
	await page
		.locator('.app-shell-main')
		.evaluate((box) => box.scrollTo({ top: 0 }));
	await page.locator(ROW_SELECTOR).first().locator('td').first().focus();
	const keys = [
		...Array<string>(ROWS - 1).fill('ArrowDown'),
		...Array<string>(ROWS - 1).fill('ArrowUp'),
	];
	for (const key of keys) {
		await page.keyboard.press(key);
		const clear = await clearanceOfFocus(page);
		expect(clear.isCell).toBe(true);
		expect(clear.above, `${key}: cell under the header`).toBeGreaterThanOrEqual(
			-1,
		);
		expect(clear.below, `${key}: cell under the pager`).toBeGreaterThanOrEqual(
			-1,
		);
	}
};

const checkScreen = async (page: Page, screen: Screen) => {
	const ids = await login(page, screen.who);
	await mockList(page, screen.api(ids), tableList(screen.list, ROWS));
	await page.goto(screen.path(ids));
	await expect(page.locator(ROW_SELECTOR)).toHaveCount(ROWS, {
		timeout: 60_000,
	});

	// The guards measure against the header and the pager: if either is no
	// longer drawn they would pass on a distance of 0, so they must exist.
	await expect(page.locator('[data-pinned-head]')).toHaveCount(1);
	await expect(page.locator('[data-list-pager]')).toHaveCount(
		screen.inCard ? 0 : 1,
	);
	expect(await tableScrollProblems(page)).toEqual([]);
	await expectLastRowClearOfPager(page);
	await expectArrowKeysStayClear(page);
};

test.describe(
	'the twelve table screens: the page scrolls, nothing is left under the pinned bars',
	{ tag: ['@shell', '@2380'] },
	() => {
		test.use({
			viewport: { width: 1280, height: 720 },
			storageState: { cookies: [], origins: [] },
		});
		test.setTimeout(60_000);

		for (const screen of SCREENS) {
			test(screen.name, ({ page }) => checkScreen(page, screen));
		}
	},
);

/** The same guard at the other widths the pinned bars change at. */
const OTHER_WIDTHS = [768, 1024];
const WIDTH_SCREENS = SCREENS.filter((screen) =>
	['tenant users', 'tenant activity', 'drafts'].includes(screen.name),
);

for (const width of OTHER_WIDTHS) {
	test.describe(
		`three table screens at ${width} px`,
		{ tag: ['@shell', '@2380'] },
		() => {
			test.use({
				viewport: { width, height: 720 },
				storageState: { cookies: [], origins: [] },
			});
			test.setTimeout(60_000);

			for (const screen of WIDTH_SCREENS) {
				test(screen.name, ({ page }) => checkScreen(page, screen));
			}
		},
	);
}

/**
 * The roles card view: the cards' tick boxes are raised and scroll under the
 * pinned search bar; the search field must still be what takes a click there.
 */
test.describe(
	'the roles card view: the search bar is not covered by the cards',
	{ tag: ['@shell', '@2380'] },
	() => {
		test.use({
			viewport: { width: 1280, height: 720 },
			storageState: { cookies: [], origins: [] },
		});
		test.setTimeout(60_000);

		test('a click in the search field never ticks a role', async ({ page }) => {
			const ids = await login(page, 'staff');
			await mockList(
				page,
				`/staff/tenants/${ids.tenantId}/roles`,
				tableList('roles', ROWS),
			);
			await page.goto(`/staff/tenants/${ids.tenantId}/roles`);
			// The card's own menu carries the same test id prefix: keep the cards with a tick box.
			const CARD =
				'[data-testid^="staff-tenant-role-card-"]:has([role="checkbox"])';
			const cards = page.locator(CARD);
			await expect(cards.first()).toBeVisible({ timeout: 30_000 });
			const search = page.locator('[data-list-toolbar] input').first();
			await expect(search).toHaveCount(1);
			const main = page.locator('.app-shell-main');

			// Bring each card's tick box, in turn, under the search field, and click
			// there: the field must take the click, never the hidden box.
			for (let index = 0; index < 8; index++) {
				const tick = cards.nth(index).getByRole('checkbox');
				await main.evaluate(
					(box, args) => {
						const bar = document
							.querySelector('[data-list-toolbar] input')!
							.getBoundingClientRect();
						const tickBox = document
							.querySelectorAll(args.card)
							[args.index]!.querySelector('[role="checkbox"]')!
							.getBoundingClientRect();
						box.scrollBy({
							top: tickBox.y + tickBox.height / 2 - (bar.y + bar.height / 2),
							behavior: 'instant',
						});
					},
					{ index, card: CARD },
				);
				const field = (await search.boundingBox())!;
				const tickBox = (await tick.boundingBox())!;
				const x = tickBox.x + tickBox.width / 2;
				const y = field.y + field.height / 2;
				const covered = await page.evaluate(
					([px, py]) =>
						!document
							.elementFromPoint(px!, py!)
							?.closest('[data-list-toolbar]'),
					[x, y],
				);
				expect(
					covered,
					`card ${index}: the tick box is over the search bar`,
				).toBe(false);
				await page.mouse.click(x, y);
				await expect(
					page.locator('[role="checkbox"][aria-checked="true"]'),
				).toHaveCount(0);
			}
		});
	},
);
