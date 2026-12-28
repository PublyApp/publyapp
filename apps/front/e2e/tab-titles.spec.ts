import { expect, test, type Page } from '@playwright/test';

import { LOCALE_COOKIE_KEY } from '@org/shared-ts/lib/constants';

import { FRONT_URL } from './helpers/compose-env';

const titles = (page: Page) => page.locator('head > title');

const setLocale = async (page: Page, locale: 'en' | 'fr') => {
	await page
		.context()
		.addCookies([{ name: LOCALE_COOKIE_KEY, value: locale, url: FRONT_URL }]);
};

test.describe('tab titles', { tag: ['@shell', '@3021'] }, () => {
	test.describe('signed out', () => {
		test.use({ storageState: { cookies: [], origins: [] } });

		for (const [locale, expected] of [
			['en', 'Sign in · PublyApp'],
			['fr', 'Se connecter · PublyApp'],
		] as const) {
			test(`the login page is titled in ${locale}, once, in the server render`, async ({
				page,
				request,
			}) => {
				await setLocale(page, locale);
				const html = await (
					await request.get('/login', {
						headers: { 'accept-language': locale },
					})
				).text();
				expect(html.match(/<title[ >]/g)).toHaveLength(1);
				expect(html).toContain(`<title>${expected}</title>`);

				await page.goto('/login');
				await expect(page).toHaveTitle(expected);
				await expect(titles(page)).toHaveCount(1);
			});
		}

		for (const [locale, expected] of [
			['en', 'Page not found · PublyApp'],
			['fr', 'Page introuvable · PublyApp'],
		] as const) {
			test(`an unknown address is titled in ${locale}`, async ({
				page,
				request,
			}) => {
				await setLocale(page, locale);
				const html = await (
					await request.get('/nope-404', {
						headers: { 'accept-language': locale },
					})
				).text();
				expect(html).toContain(`<title>${expected}</title>`);

				await page.goto('/nope-404');
				await expect(page).toHaveTitle(expected);
			});
		}
	});

	test('a list page, a detail page and a language change', async ({ page }) => {
		await setLocale(page, 'en');
		await page.goto('/staff/tenants');
		await expect(page).toHaveTitle('Organizations · PublyApp');

		await page
			.locator('a[href^="/staff/tenants/"]:not([href$="/new"])')
			.first()
			.click();
		const name = page.getByTestId('app-shell-breadcrumb-entity-name').first();
		await expect(name).toBeVisible();
		const tenantName = (await name.textContent())?.trim() ?? '';
		expect(tenantName).not.toBe('');
		await expect(page).toHaveTitle(`${tenantName} · PublyApp`);
		await expect(titles(page)).toHaveCount(1);

		const detailPath = new URL(page.url()).pathname;
		await page.goto(`${detailPath}/users`);
		await expect(page).toHaveTitle(`Users · ${tenantName} · PublyApp`);

		await setLocale(page, 'fr');
		await page.goto('/staff/tenants');
		await expect(page).toHaveTitle('Organisations · PublyApp');
	});

	test('the title follows a language change without a reload', async ({
		page,
	}) => {
		await setLocale(page, 'en');
		await page.goto('/staff/tenants');
		await expect(page).toHaveTitle('Organizations · PublyApp');

		await page.getByTestId('app-shell-user-menu-trigger').click();
		await page.getByTestId('app-shell-user-menu-language').click();
		await page.getByTestId('app-shell-user-menu-language-fr').click();

		await expect(page).toHaveTitle('Organisations · PublyApp');
		await expect(titles(page)).toHaveCount(1);
	});

	test('the three jobs pages, and a missing item, have their own title', async ({
		page,
	}) => {
		await setLocale(page, 'en');
		for (const [path, expected] of [
			['/staff/jobs', 'Queue · PublyApp'],
			['/staff/jobs/dead-letter', 'Dead letters · PublyApp'],
			['/staff/jobs/system-jobs', 'System jobs · PublyApp'],
		] as const) {
			await page.goto(path);
			await expect(page).toHaveTitle(expected);
		}

		await page.goto('/staff/tenants/00000000-0000-7000-8000-000000000000');
		await expect(page).toHaveTitle('Page not found · PublyApp');
	});
});
