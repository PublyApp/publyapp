import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL, getSessionTokenFromBrowser } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

declare global {
	interface Window {
		__writes?: { count: number };
	}
}

type Screen = {
	name: string;
	/** The page's path; `{tenant}` is an organisation of the stack. */
	path: string;
	/** The list's API path, answered empty while a search or filter is asked. */
	api: string;
	testId: string;
	/** The search box, when it is not `${testId}-search`. */
	searchTestId?: string;
	/** One filter the address can hold, and its query parameter. */
	filter: string;
	/** The filter is applied in the page, not by the API. */
	localFilter?: boolean;
};

const SCREENS: Screen[] = [
	{
		name: 'organisations',
		path: '/staff/tenants',
		api: '/staff/tenants',
		testId: 'staff-tenants-table',
		filter: 'status=suspended',
	},
	{
		name: 'staff members',
		path: '/staff/staff-users',
		api: '/staff/users',
		testId: 'staff-users-table',
		filter: 'status=suspended',
	},
	{
		name: 'staff roles',
		path: '/staff/roles',
		api: '/staff/roles',
		testId: 'staff-roles-table',
		filter: 'type=system',
	},
	{
		name: 'staff invitations',
		path: '/staff/invitations',
		api: '/staff/invitations',
		testId: 'staff-invitations-table',
		filter: 'status=pending',
	},
	{
		name: 'queue',
		path: '/staff/jobs',
		api: '/staff/jobs/queue',
		testId: 'staff-jobs-queue-table',
		filter: 'status=processing',
	},
	{
		name: 'dead letters',
		path: '/staff/jobs/dead-letter',
		api: '/staff/jobs/dead-letter',
		testId: 'staff-jobs-dead-letter-table',
		filter: 'state=open',
		localFilter: true,
	},
	{
		name: 'audit logs',
		path: '/staff/audit-logs',
		api: '/staff/audit-logs',
		testId: 'staff-audit-logs-history',
		searchTestId: 'staff-audit-logs-search',
		filter: 'sensitivity=sensitive',
		localFilter: true,
	},
	{
		name: 'organisation members',
		path: '/staff/tenants/{tenant}/users',
		api: '/staff/tenants/{tenant}/users',
		testId: 'staff-tenant-users-table',
		filter: 'status=suspended',
	},
	{
		name: 'organisation invitations',
		path: '/staff/tenants/{tenant}/invitations',
		api: '/staff/tenants/{tenant}/invitations',
		testId: 'staff-tenant-invitations-table',
		filter: 'status=pending',
	},
	{
		name: 'organisation roles',
		path: '/staff/tenants/{tenant}/roles',
		api: '/staff/tenants/{tenant}/roles',
		testId: 'staff-tenant-roles-grid',
		filter: 'is_full_access=true',
	},
];

const CASES = [
	{ name: 'a search', query: () => 'q=zzzqq' },
	{ name: 'a filter', query: (screen: Screen) => screen.filter },
	{
		name: 'a search and a filter',
		query: (screen: Screen) => `q=zzzqq&${screen.filter}`,
	},
];

/** The request carries the search or the filter the screen was opened with. */
const asksForLess = (url: URL, screen: Screen) =>
	['q', screen.filter.split('=')[0]].some((key) => url.searchParams.has(key));

/** The list API answers empty while it is asked for a narrowing, and lets the
 * stack answer otherwise; the requests are kept. */
const watchList = async (page: Page, screen: Screen, api: string) => {
	const requests: { narrowed: boolean }[] = [];
	await page.route(`**${api}**`, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (
			request.method() !== 'GET' ||
			url.origin !== API_BASE_URL ||
			url.pathname !== api
		) {
			await route.fallback();
			return;
		}
		const narrowed = asksForLess(url, screen);
		requests.push({ narrowed });
		if (!narrowed) {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ data: [], nextCursor: null }),
		});
	});
	return requests;
};

/** Every write to the address goes through the history API. */
const countAddressWrites = async (page: Page) => {
	await page.addInitScript(() => {
		const writes = { count: 0 };
		window.__writes = writes;
		for (const method of ['pushState', 'replaceState'] as const) {
			const original = history[method].bind(history);
			history[method] = (...args: Parameters<History['pushState']>) => {
				writes.count += 1;
				original(...args);
			};
		}
	});
	return (): Promise<number> =>
		page.evaluate((): number => window.__writes?.count ?? 0);
};

const firstTenantId = async (page: Page): Promise<string> => {
	const token = await getSessionTokenFromBrowser(page, 'staff');
	const response = await page.request.get(`${API_BASE_URL}/staff/tenants`, {
		headers: token ? { 'X-Session-Token': token } : undefined,
	});
	const body: { data: { id: string }[] } = await response.json();
	expect(body.data.length, 'an organisation in the stack').toBeGreaterThan(0);
	return body.data[0].id;
};

test.describe(
	'Clear on every list screen',
	{ tag: ['@shell', '@3018'] },
	() => {
		test.setTimeout(180_000);

		for (const screen of SCREENS) {
			for (const scenario of CASES) {
				test(`${screen.name}: ${scenario.name}`, async ({ page }) => {
					await loginAsStaffAdmin(page);
					const tenant = screen.path.includes('{tenant}')
						? await firstTenantId(page)
						: '';
					const path = screen.path.replace('{tenant}', tenant);
					const requests = await watchList(
						page,
						screen,
						screen.api.replace('{tenant}', tenant),
					);
					const writes = await countAddressWrites(page);

					await page.goto(`${path}?${scenario.query(screen)}`);
					const state = page.getByTestId(`${screen.testId}-no-match`);
					await expect(state).toBeVisible({ timeout: 60_000 });

					// The mock must have met the list's real path.
					if (!screen.localFilter || scenario.name !== 'a filter') {
						expect(requests.some((r) => r.narrowed)).toBe(true);
					}
					const before = await writes();
					const seen = requests.length;
					await state.getByRole('button', { name: 'Clear' }).click();

					await expect(state).toBeHidden();
					// Nothing the clear removed is left, and nothing else moved.
					const search = new URL(page.url()).searchParams;
					expect([...search.keys()]).toEqual([]);
					await page.waitForTimeout(700);
					expect(await writes()).toBe(before + 1);
					expect(requests.slice(seen).filter((r) => r.narrowed)).toEqual([]);
					await expect(
						page.getByTestId(screen.searchTestId ?? `${screen.testId}-search`),
					).toBeFocused();
				});
			}
		}
	},
);
