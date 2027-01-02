import { expect, test, type Locator, type Page } from '@playwright/test';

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

		await page
			.locator('[data-testid="app-shell-user-menu-trigger"]:visible')
			.click();
		await expect(
			page.locator('[data-slot="responsive-menu-content"]'),
		).toBeVisible();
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
			await tab2
				.locator('[data-testid="app-shell-user-menu-trigger"]:visible')
				.click();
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

const STAFF = /\/staff(?:[/?#]|$)/;
const TENANT = /\/tenant(?:[/?#]|$)/;

/** A page with typed text, reached the way a person reaches it. */
type Typed = { open: SignIn; field: (page: Page) => Locator };

const staffForm: Typed = {
	open: async (page) => {
		await asStaff(page);
		await page.goto('/staff/roles/new');
		await expect(page.getByTestId('staff-role-create-page')).toBeVisible();
	},
	field: (page) => page.locator('input[name="name"]'),
};
const tenantForm: Typed = {
	open: async (page) => {
		await asTenant(page);
		await page.goto('/tenant/account');
		await expect(page.getByTestId('tenant-account-profile-page')).toBeVisible();
	},
	field: (page) => page.locator('input[name="firstName"]'),
};
const tenantDrawer: Typed = {
	open: async (page) => {
		await asTenant(page);
		await page.goto('/tenant/settings/members');
		await page.getByTestId('tenant-invite-member').click();
		await expect(page.getByTestId('invite-member-drawer')).toBeVisible();
	},
	field: (page) =>
		page.getByTestId('invite-member-drawer').locator('input[name="email"]'),
};

/** The server has told this tab who is signed in (the tabs share that fact). */
const personKnown = (page: Page) =>
	page.waitForFunction(() =>
		window.localStorage.getItem('publyapp:signed-in-person'),
	);

/** Opens `typed` in `page`, and types with the real keyboard. Any dialog of
 * the browser is recorded: no leave may ever ask a question. */
const openAndType = async (
	page: Page,
	typed: Typed,
	waitForPerson = true,
): Promise<string[]> => {
	const dialogs: string[] = [];
	page.on('dialog', (dialog) => {
		dialogs.push(dialog.message());
		void dialog.dismiss();
	});
	await typed.open(page);
	if (waitForPerson) {
		await personKnown(page);
	}
	await typed.field(page).click();
	await page.keyboard.type('typed by the first person');
	return dialogs;
};

const userMenu = (page: Page) =>
	page.locator('[data-testid="app-shell-user-menu-trigger"]:visible');

/** The way a tab is brought back to the front (TanStack Query listens on window). */
const comeBackToFront = (page: Page) =>
	page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', {
			value: 'hidden',
			configurable: true,
		});
		window.dispatchEvent(new Event('visibilitychange'));
		Object.defineProperty(document, 'visibilityState', {
			value: 'visible',
			configurable: true,
		});
		window.dispatchEvent(new Event('visibilitychange'));
		window.dispatchEvent(new Event('focus'));
	});

const makeDeaf = (page: Page) =>
	page.addInitScript(() => {
		Reflect.deleteProperty(window, 'BroadcastChannel');
	});

/** The cookie is shared by the whole context: signing in as someone else in a
 * second tab sends no sign-out message, only a sign-in one. */
const signInElsewhere = async (page: Page, signIn: SignIn): Promise<Page> => {
	const tab2 = await page.context().newPage();
	await page.context().clearCookies();
	await signIn(tab2);
	return tab2;
};

const newPersonStays = async (tab2: Page) => {
	await tab2.waitForTimeout(1500);
	await expect(tab2).not.toHaveURL(/\/login/);
	await tab2.reload();
	await expect(tab2).not.toHaveURL(/\/login/);
};

test.describe(
	'a tab follows a sign-in made in another tab',
	{ tag: ['@auth', '@3071'] },
	() => {
		test.use({ storageState: { cookies: [], origins: [] } });

		const told: Array<[string, Typed, SignIn, RegExp]> = [
			['a page form, staff to tenant', staffForm, asTenant, TENANT],
			['a page form, tenant to staff', tenantForm, asStaff, STAFF],
			['a drawer, tenant to staff', tenantDrawer, asStaff, STAFF],
		];
		for (const [name, typed, second, landing] of told) {
			test(`${name}, told by the message: the tab leaves without a question and the new person stays signed in`, async ({
				page,
			}) => {
				const dialogs = await openAndType(page, typed);

				const tab2 = await signInElsewhere(page, second);

				await expect(page).toHaveURL(landing, { timeout: 15_000 });
				await expect(userMenu(page)).toBeVisible();
				expect(dialogs).toEqual([]);
				await newPersonStays(tab2);
			});
		}

		const missed: Array<[string, Typed, SignIn, RegExp]> = [
			['a page form, staff to tenant', staffForm, asTenant, TENANT],
			['a page form, tenant to staff', tenantForm, asStaff, STAFF],
		];
		for (const [name, typed, second, landing] of missed) {
			test(`${name}, tab that missed the message and holds data older than 30 s: back at the front it leaves and the new person stays signed in`, async ({
				page,
			}) => {
				await makeDeaf(page);
				await page.clock.install();
				const dialogs = await openAndType(page, typed);
				const tab2 = await signInElsewhere(page, second);
				await page.clock.fastForward('00:00:31');

				await comeBackToFront(page);

				await expect(page).toHaveURL(landing, { timeout: 15_000 });
				expect(dialogs).toEqual([]);
				await newPersonStays(tab2);
			});
		}

		test('the organisation list (no person read there): the tab follows the new person, who stays signed in', async ({
			page,
		}) => {
			await loginAsTenantUser(page, MULTI_TENANT_USER_CREDENTIALS);
			await expect(page.getByTestId('tenant-portal-picker')).toBeVisible();

			const tab2 = await signInElsewhere(page, asStaff);

			await expect(page).toHaveURL(STAFF, { timeout: 15_000 });
			await newPersonStays(tab2);
		});

		test('the first read of the person failed: the app asks before leaving, and Stay keeps the text', async ({
			page,
		}) => {
			let refuse = true;
			await page.route('**/auth/user-auth-data', (route) =>
				refuse ? route.abort() : route.continue(),
			);
			const dialogs = await openAndType(page, tenantForm, false);

			// The read is retried a few times (1 s, 2 s, 4 s); wait until it has given up.
			await page.waitForTimeout(8000);
			refuse = false;
			const tab2 = await signInElsewhere(page, asStaff);

			// No browser dialog: the app's own question protects the typed text.
			const question = page.getByRole('alertdialog');
			await expect(question).toContainText('Leave without saving?', {
				timeout: 15_000,
			});
			await question.getByRole('button', { name: /stay|cancel/i }).click();
			await expect(tenantForm.field(page)).toHaveValue(
				/typed by the first person/,
			);
			expect(dialogs).toEqual([]);
			await newPersonStays(tab2);
		});

		test('the first read of the person failed and nothing was typed: the tab leaves at once', async ({
			page,
		}) => {
			let refuse = true;
			await page.route('**/auth/user-auth-data', (route) =>
				refuse ? route.abort() : route.continue(),
			);
			await asStaff(page);
			await page.goto('/staff/roles/new');
			await expect(page.getByTestId('staff-role-create-page')).toBeVisible();

			// The read is retried a few times (1 s, 2 s, 4 s); wait until it has given up.
			await page.waitForTimeout(8000);
			refuse = false;
			const tab2 = await signInElsewhere(page, asTenant);

			await expect(page).toHaveURL(TENANT, { timeout: 15_000 });
			await newPersonStays(tab2);
		});

		test('a slow /login: the old page cannot be used while it loads', async ({
			page,
		}) => {
			await openAndType(page, staffForm);
			await page.route('**/login', async (route) => {
				if (route.request().resourceType() === 'document') {
					await new Promise((resolve) => setTimeout(resolve, 5000));
				}
				await route.continue();
			});

			// The old page is replaced by the load, so what it saw is kept for the next one.
			await page.evaluate(() => {
				new MutationObserver(() => {
					if (document.documentElement.inert) {
						window.sessionStorage.setItem('sawInert', 'yes');
					}
				}).observe(document.documentElement, {
					attributes: true,
					attributeFilter: ['inert'],
				});
			});

			await signInElsewhere(page, asTenant);

			await expect(page).toHaveURL(TENANT, { timeout: 30_000 });
			expect(
				await page.evaluate(() => window.sessionStorage.getItem('sawInert')),
			).toBe('yes');
		});

		test('the same person signing in again: nothing is lost', async ({
			page,
		}) => {
			const dialogs = await openAndType(page, tenantForm);

			await signInElsewhere(page, asTenant);
			await page.waitForTimeout(2000);

			await expect(tenantForm.field(page)).toHaveValue(
				/typed by the first person/,
			);
			expect(dialogs).toEqual([]);
		});

		test('the answer of the server fails: nothing is decided and the text stays', async ({
			page,
		}) => {
			await openAndType(page, tenantForm);
			await page.route('**/auth/user-auth-data', (route) => route.abort());

			await signInElsewhere(page, asStaff);
			await page.waitForTimeout(2000);

			await expect(page).toHaveURL(/\/tenant\/account/);
			await expect(tenantForm.field(page)).toHaveValue(
				/typed by the first person/,
			);
		});
	},
);
