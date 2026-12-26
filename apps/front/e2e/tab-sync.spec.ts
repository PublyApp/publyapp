import { expect, test, type Page } from '@playwright/test';

import {
	loginAsStaffAdmin,
	loginAsTenantUser,
	MULTI_TENANT_USER_CREDENTIALS,
	SINGLE_TENANT_ADMIN_CREDENTIALS,
} from './helpers/login';

const THEME_TOGGLE_TEST_ID = 'theme-toggle';

test.describe('logout in one tab', { tag: ['@auth', '@806'] }, () => {
	// Own clean context, not the shared staff-admin `storageState`: the day
	// `clearSession` starts revoking the session server-side (queued —
	// review-r3-tests.md F11), logging out here would invalidate the token
	// every other `chromium`-project test running concurrently is relying on.
	test.use({ storageState: { cookies: [], origins: [] } });

	test('logout in one tab bounces every other authed tab to /login', async ({
		page,
	}) => {
		await loginAsStaffAdmin(page);

		const otherTab = await page.context().newPage();
		await otherTab.goto('/staff/staff-users');
		await expect(otherTab.getByTestId('staff-users-table')).toBeVisible();

		await page.getByTestId('app-shell-user-menu-trigger').click();
		await expect(page.getByTestId('app-shell-user-menu')).toBeVisible();
		await page.getByTestId('app-shell-user-menu-logout').click();

		await expect(page).toHaveURL(/\/login$/);
		await expect(otherTab).toHaveURL(/\/login$/, { timeout: 10_000 });
		await expect(otherTab.getByTestId('auth-login-form')).toBeVisible();
	});
});

test('toggling the theme in one tab flips it in every other tab', async ({
	page,
}) => {
	await loginAsStaffAdmin(page);

	const otherTab = await page.context().newPage();
	await otherTab.goto('/staff/staff-users');
	await expect(otherTab.getByTestId('staff-users-table')).toBeVisible();

	const otherTabHtmlClassBefore = await otherTab
		.locator('html')
		.getAttribute('class');

	await page.getByTestId(THEME_TOGGLE_TEST_ID).click();

	await expect
		.poll(async () => otherTab.locator('html').getAttribute('class'), {
			timeout: 10_000,
		})
		.not.toBe(otherTabHtmlClassBefore);
});

test.describe('logging in on a parked tab', { tag: ['@auth', '@806'] }, () => {
	// The `chromium` project supplies a pre-authenticated staff-admin
	// `storageState` (playwright.config.ts, review-r1-tests.md F29) so the
	// other tests in this file can skip a real form login. This test's whole
	// premise is a tab that starts logged OUT and only becomes authenticated
	// via the OTHER tab's login — with that storageState in place, the
	// parked tab's `/login` visit would already carry a valid session and
	// redirect straight to the workspace instead of showing the login form,
	// so it needs its own clean context.
	test.use({ storageState: { cookies: [], origins: [] } });

	test('logging in on one parked /login tab moves it into the workspace', async ({
		page,
	}) => {
		const parkedTab = await page.context().newPage();
		await parkedTab.goto('/login');
		await expect(parkedTab.getByTestId('auth-login-form')).toBeVisible();

		await loginAsStaffAdmin(page);

		await expect(parkedTab).toHaveURL(/\/staff(?:\/dashboard)?(?:[?#].*)?$/, {
			timeout: 10_000,
		});
	});
});

const TENANT_HEADER = 'x-publyapp-tenantid';
const SELECTED_TENANT_KEY = 'publyapp:selected-tenant-id';

/** Every organisation id the page's API requests name. */
const trackTenantIds = (page: Page): Set<string> => {
	const ids = new Set<string>();
	page.on('request', (request) => {
		const id = request.headers()[TENANT_HEADER];
		if (id) {
			ids.add(id);
		}
	});
	return ids;
};

const workspaceName = async (page: Page): Promise<string> => {
	const name = page.locator(
		'[data-testid="tenant-workspace-tenant-name"]:visible',
	);
	await expect(name).toBeVisible();
	return (await name.textContent()) ?? '';
};

test.describe(
	'each tab keeps its own organisation',
	{ tag: ['@tenant-workspace', '@2833'] },
	() => {
		// A member of two organisations, in a clean context of its own.
		test.use({ storageState: { cookies: [], origins: [] } });

		test('another tab choosing an organisation never moves or loses an open form, and sign-out ends both', async ({
			page,
			context,
		}) => {
			// Tab 1 picks the first organisation, then types a draft for it.
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await expect(page.getByTestId('tenant-portal-picker')).toBeVisible();
			await page.getByTestId('tenant-portal-row').first().click();
			const nameA = await workspaceName(page);

			const idsInTab1 = trackTenantIds(page);
			await page.goto('/tenant/posts/drafts');
			await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible();
			await page.getByTestId('tenant-posts-new-post').click();
			const body = page.getByTestId('tenant-posts-create-body');
			await expect(body).toBeVisible();
			const typed = 'Typed in the first tab for the first organisation';
			await body.fill(typed);
			await expect.poll(() => idsInTab1.size).toBe(1);
			const [tenantIdA] = [...idsInTab1];

			// Tab 2 forgets its own choice and the shared one, reloads, and picks
			// the OTHER organisation through the real picker.
			const tab2 = await context.newPage();
			await tab2.goto('/tenant');
			await workspaceName(tab2);
			await tab2.evaluate((key) => {
				window.sessionStorage.removeItem(key);
				window.localStorage.removeItem(key);
			}, SELECTED_TENANT_KEY);
			await tab2.reload();
			await expect(tab2.getByTestId('tenant-portal-picker')).toBeVisible();
			// Counted from here: before its choice was forgotten, tab 2 had loaded
			// the first organisation like tab 1.
			const idsInTab2 = trackTenantIds(tab2);
			await tab2
				.getByTestId('tenant-portal-row')
				.filter({ hasNotText: nameA })
				.click();
			expect(await workspaceName(tab2)).not.toBe(nameA);

			// Tab 1 is untouched: same organisation, same text, same header.
			await expect(
				page.locator('[data-testid="tenant-workspace-tenant-name"]:visible'),
			).toHaveText(nameA);
			await expect(body).toHaveValue(typed);
			expect(idsInTab1.size).toBe(1);
			expect(idsInTab2.has(tenantIdA)).toBe(false);
			await page.reload();
			expect(await workspaceName(page)).toBe(nameA);
			expect([...idsInTab1]).toEqual([tenantIdA]);

			// Signing out in tab 2 sends both tabs to /login (the page being
			// signed out must not redirect to /tenant on the way).
			await tab2.getByTestId('app-shell-user-menu-trigger').click();
			await tab2.getByTestId('app-shell-user-menu-logout').click();
			await expect(tab2).toHaveURL(/\/login/);
			await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });

			// Signing in again shows the picker in both: no organisation survives.
			await page.getByTestId('auth-login-form').waitFor();
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await expect(page.getByTestId('tenant-portal-picker')).toBeVisible();
			await tab2.goto('/tenant');
			await expect(tab2.getByTestId('tenant-portal-picker')).toBeVisible();
		});
	},
);

type SignIn = (page: Page) => Promise<void>;

const asStaff: SignIn = (page) => loginAsStaffAdmin(page);
const asTenant: SignIn = (page) =>
	loginAsTenantUser(page, SINGLE_TENANT_ADMIN_CREDENTIALS);

const userMenu = (page: Page) =>
	page.getByTestId('app-shell-user-menu-trigger');

const comeBackToFront = (page: Page) =>
	page.evaluate(() => window.dispatchEvent(new Event('focus')));

/** The cookie is shared by the whole context: signing in as someone else in a
 * second tab sends no sign-out message, only a sign-in one. */
const signInElsewhere = async (page: Page, signIn: SignIn): Promise<Page> => {
	const tab2 = await page.context().newPage();
	await page.context().clearCookies();
	await signIn(tab2);
	return tab2;
};

test.describe(
	'a tab follows a sign-in made in another tab',
	{ tag: ['@auth', '@3071'] },
	() => {
		test.use({ storageState: { cookies: [], origins: [] } });

		const cases: Array<[string, SignIn, SignIn, RegExp]> = [
			['staff to tenant', asStaff, asTenant, /\/tenant(?:[/?#]|$)/],
			['tenant to staff', asTenant, asStaff, /\/staff(?:[/?#]|$)/],
		];

		for (const [name, first, second, landing] of cases) {
			test(`${name}, told by the message: the tab opens for the new person and the new person stays signed in`, async ({
				page,
			}) => {
				await first(page);
				await expect(userMenu(page)).toBeVisible();

				const tab2 = await signInElsewhere(page, second);

				await expect(page).toHaveURL(landing, { timeout: 15_000 });
				await expect(userMenu(page)).toBeVisible();
				await tab2.waitForTimeout(1500);
				await expect(tab2).not.toHaveURL(/\/login/);
				await tab2.reload();
				await expect(tab2).not.toHaveURL(/\/login/);
			});

			test(`${name}, tab that missed the message: back at the front it opens for the new person`, async ({
				page,
			}) => {
				await page.addInitScript(() => {
					Reflect.deleteProperty(window, 'BroadcastChannel');
				});
				await first(page);
				await expect(userMenu(page)).toBeVisible();
				const tab2 = await signInElsewhere(page, second);
				await tab2.waitForTimeout(500);
				await expect(page).not.toHaveURL(landing);

				await comeBackToFront(page);

				await expect(page).toHaveURL(landing, { timeout: 15_000 });
				await expect(tab2).not.toHaveURL(/\/login/);
			});
		}

		test('the same person signing in again: nothing is lost', async ({
			page,
		}) => {
			await loginAsTenantUser(page, SINGLE_TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/posts/drafts');
			await page.getByTestId('tenant-posts-new-post').click();
			const body = page.getByTestId('tenant-posts-create-body');
			await body.fill('Typed before the same person signed in again');

			await signInElsewhere(page, asTenant);
			await page.waitForTimeout(2000);

			await expect(body).toHaveValue(
				'Typed before the same person signed in again',
			);
		});

		test('the answer of the server fails: nothing is decided and the text stays', async ({
			page,
		}) => {
			await loginAsTenantUser(page, SINGLE_TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/posts/drafts');
			await page.getByTestId('tenant-posts-new-post').click();
			const body = page.getByTestId('tenant-posts-create-body');
			await body.fill('Typed while the answer fails');
			await page.route('**/auth/user-auth-data', (route) => route.abort());

			await signInElsewhere(page, asStaff);
			await page.waitForTimeout(2000);

			await expect(page).toHaveURL(/\/tenant\/posts\/drafts/);
			await expect(body).toHaveValue('Typed while the answer fails');
		});
	},
);
