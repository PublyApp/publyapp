import { expect, test } from '@playwright/test';

import { LOCALE_COOKIE_KEY } from '@org/shared-ts/lib/constants';

import { loginAsStaffAdmin } from './helpers/login';

const otherLocale = (locale: string | null): 'en' | 'fr' =>
	locale === 'fr' ? 'en' : 'fr';

const LOGOUT_LABEL = {
	en: 'Log out',
	fr: 'Se déconnecter',
} satisfies Record<'en' | 'fr', string>;

test.describe('locale switch', { tag: ['@i18n', '@806'] }, () => {
	test('switching locale from the user menu updates html lang and translated copy, and persists across reload', async ({
		page,
	}) => {
		await loginAsStaffAdmin(page);

		const initialLocale = await page.locator('html').getAttribute('lang');
		const targetLocale = otherLocale(initialLocale);

		await page
			.locator('[data-testid="app-shell-user-menu-trigger"]:visible')
			.click();
		await expect(
			page.locator('[data-slot="responsive-menu-content"]'),
		).toBeVisible();
		await page
			.getByTestId(`app-shell-user-menu-language-${targetLocale}`)
			.click();

		await expect(page.locator('html')).toHaveAttribute('lang', targetLocale, {
			timeout: 10_000,
		});

		// The menu may or may not stay open after selecting a radio item — reopen
		// it to check translated copy regardless.
		await page.keyboard.press('Escape');
		await page
			.locator('[data-testid="app-shell-user-menu-trigger"]:visible')
			.click();
		await expect(page.getByTestId('app-shell-user-menu-logout')).toHaveText(
			LOGOUT_LABEL[targetLocale],
		);
		await page.keyboard.press('Escape');

		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('lang', targetLocale);
	});

	test('switching locale in one tab flips html lang in every other tab without a reload', async ({
		page,
	}) => {
		await loginAsStaffAdmin(page);

		const otherTab = await page.context().newPage();
		await otherTab.goto('/staff/staff-users');
		await expect(otherTab.getByTestId('staff-users-table')).toBeVisible();

		const otherTabLangBefore = await otherTab
			.locator('html')
			.getAttribute('lang');
		const targetLocale = otherLocale(otherTabLangBefore);

		await page
			.locator('[data-testid="app-shell-user-menu-trigger"]:visible')
			.click();
		await page
			.getByTestId(`app-shell-user-menu-language-${targetLocale}`)
			.click();

		await expect(page.locator('html')).toHaveAttribute('lang', targetLocale, {
			timeout: 10_000,
		});

		await expect
			.poll(async () => otherTab.locator('html').getAttribute('lang'), {
				timeout: 10_000,
			})
			.toBe(targetLocale);
	});
});

test.describe(
	'locale switch — anonymous first visit',
	{ tag: ['@i18n', '@806'] },
	() => {
		// Fresh browser, French locale: no storage state, no locale cookie. The
		// browser's Accept-Language alone must decide the first render (D1), and
		// the visit must not write the cookie.
		test.use({
			locale: 'fr-FR',
			storageState: { cookies: [], origins: [] },
		});

		test('renders the login page in French without writing a locale cookie', async ({
			page,
			context,
		}) => {
			await page.goto('/login');

			await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
			await expect(
				page.getByRole('heading', { name: 'Se connecter' }),
			).toBeVisible();
			await expect(page).toHaveTitle('Se connecter · PublyApp');

			const cookies = await context.cookies();
			expect(cookies.some((cookie) => cookie.name === LOCALE_COOKIE_KEY)).toBe(
				false,
			);
		});

		test('the auth-page switch flips to English and stores the explicit choice', async ({
			page,
			context,
		}) => {
			await page.goto('/login');

			await page
				.locator('[data-testid="auth-layout-language-button"]:visible')
				.click();
			await page.getByTestId('auth-layout-language-en').click();

			await expect(page.locator('html')).toHaveAttribute('lang', 'en', {
				timeout: 10_000,
			});
			const cookies = await context.cookies();
			expect(
				cookies.find((cookie) => cookie.name === LOCALE_COOKIE_KEY)?.value,
			).toBe('en');
		});

		test('the landing page header offers the switch too', async ({ page }) => {
			await page.goto('/');

			await expect(
				page.locator('[data-testid="landing-language-button"]:visible'),
			).toBeVisible();
		});
	},
);
