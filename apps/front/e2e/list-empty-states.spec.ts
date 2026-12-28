import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import { loginAsStaffAdmin, setLocaleCookie } from './helpers/login';

const API = '/staff/tenants';
const TABLE = 'staff-tenants-table';

const ids = (index: number) =>
	`0197b8f0-a001-7ccc-8ccc-${String(index).padStart(12, '0')}`;

/** The organisations API answers with `count` rows (none: an empty list). */
const mockTenants = async (page: Page, count: number) => {
	await page.route(`**${API}**`, async (route) => {
		const request = route.request();
		if (request.method() !== 'GET' || !isApiPath(request.url(), API)) {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				data: Array.from({ length: count }, (_, index) => ({
					id: ids(index),
					name: `Organisation ${index}`,
					status: 'Active',
					usersCount: index,
					maxUsers: 50,
				})),
				nextCursor: null,
			}),
		});
	});
};

const open = async (page: Page, path: string, count = 0) => {
	await loginAsStaffAdmin(page);
	await mockTenants(page, count);
	await page.goto(path);
};

test.describe(
	'a list with no row: nothing yet, or no result',
	{ tag: ['@shell', '@3018'] },
	() => {
		test.setTimeout(150_000);

		test('a filter from the address names the filters, and Clear removes it', async ({
			page,
		}) => {
			await open(page, `/staff/tenants?status=suspended`);
			const state = page.getByTestId(`${TABLE}-no-match`);
			await expect(state).toBeVisible({ timeout: 60_000 });
			await expect(state).toContainText('No results');
			await expect(state).toContainText('Nothing matches these filters.');

			await state.getByRole('button', { name: 'Clear' }).click();
			await expect(page).not.toHaveURL(/status=/);
			await expect(page.getByTestId(`${TABLE}-search`)).toBeFocused();
		});

		test('a search names the search, and Clear removes it', async ({
			page,
		}) => {
			await open(page, '/staff/tenants?q=zzz');
			const state = page.getByTestId(`${TABLE}-no-match`);
			await expect(state).toContainText('Nothing matches your search.', {
				timeout: 60_000,
			});

			await state.getByRole('button', { name: 'Clear' }).click();
			await expect(page).not.toHaveURL(/q=/);
			await expect(page.getByTestId(`${TABLE}-search`)).toBeFocused();
		});

		test('a search and a filter together are both named, and Clear removes both at once', async ({
			page,
		}) => {
			await open(page, '/staff/tenants?q=zzz&status=suspended');
			const state = page.getByTestId(`${TABLE}-no-match`);
			await expect(state).toContainText(
				'Nothing matches your search and these filters.',
				{ timeout: 60_000 },
			);

			await state.getByRole('button', { name: 'Clear' }).click();
			await expect(page).not.toHaveURL(/q=|status=/);
		});

		test('no search and no filter says the list is empty, without Clear', async ({
			page,
		}) => {
			await open(page, '/staff/tenants');
			const state = page.getByTestId(`${TABLE}-empty`);
			await expect(state).toContainText('Nothing here — yet', {
				timeout: 60_000,
			});
			await expect(state.getByRole('button')).toHaveCount(0);
		});

		test('the texts are in French too', async ({ page }) => {
			await setLocaleCookie(page, 'fr');
			await open(page, '/staff/tenants?q=zzz&status=suspended');
			const state = page.getByTestId(`${TABLE}-no-match`);
			await expect(state).toContainText(
				'Rien ne correspond à votre recherche et à ces filtres.',
				{ timeout: 60_000 },
			);
			await expect(
				state.getByRole('button', { name: 'Effacer' }),
			).toBeVisible();
		});
	},
);

/** At the end of the scroll the last row and the totals are above the bar, and
 * the pager under it is transparent but still there, locked, for a reader. */
const expectBarClearOfContent = async (page: Page, lastRow: string) => {
	const bar = page.getByTestId('floating-selection-bar');
	await expect(bar).toBeVisible();
	await page.evaluate(() => {
		for (const element of [
			document.scrollingElement,
			document.querySelector('.app-shell-main'),
		]) {
			element?.scrollTo(0, 1e6);
		}
	});
	await expect(page.getByRole('checkbox', { name: lastRow })).toBeInViewport();
	const bottoms = await page.evaluate((rowName) => {
		const bottom = (element: Element | null) =>
			element?.getBoundingClientRect().bottom ?? null;
		const row = [...document.querySelectorAll('[role="checkbox"]')].find(
			(box) => box.getAttribute('aria-label') === rowName,
		);
		const bar = document.querySelector(
			'[data-testid="floating-selection-bar"]',
		);
		const pager = document.querySelector('[data-list-pager] > *');
		return {
			row: bottom(row ?? null),
			totals: bottom(document.querySelector('[data-pinned-foot]')),
			barTop: bar?.getBoundingClientRect().top ?? null,
			pagerOpacity: pager ? getComputedStyle(pager).opacity : null,
			pagerLocked: document.querySelectorAll(
				'[data-list-pager] button:disabled',
			).length,
		};
	}, lastRow);
	expect(bottoms.barTop).not.toBeNull();
	expect(bottoms.row).not.toBeNull();
	expect(bottoms.row!).toBeLessThanOrEqual(bottoms.barTop! + 1);
	expect(bottoms.totals).not.toBeNull();
	expect(bottoms.totals!).toBeLessThanOrEqual(bottoms.barTop! + 1);
	expect(bottoms.pagerOpacity).toBe('0');
	expect(bottoms.pagerLocked).toBeGreaterThan(0);
	await expect(bar).toBeInViewport({ ratio: 1 });
};

const selectRows = async (page: Page, count: number) => {
	for (let index = 0; index < count; index += 1) {
		await page
			.getByRole('checkbox', {
				name: new RegExp(`^(Select|Sélectionner) Organisation ${index}$`),
			})
			.click();
	}
};

test.describe(
	'the selection bar hides nothing of the list at the end of the scroll',
	{ tag: ['@shell', '@3078'] },
	() => {
		test.setTimeout(150_000);

		for (const [locale, label] of [
			['en', 'selected'],
			['fr', 'sélectionné'],
		] as const) {
			for (const width of [768, 1024, 1440, 1920]) {
				test(`${locale} at ${width} px, with a long selection count`, async ({
					page,
				}) => {
					await page.setViewportSize({ width, height: 800 });
					if (locale === 'fr') {
						await setLocaleCookie(page, 'fr');
					}
					await open(page, '/staff/tenants', 40);
					await expect(page.getByTestId(`${TABLE}-footer`)).toBeVisible({
						timeout: 60_000,
					});
					await selectRows(page, 12);
					await expect(page.getByText(new RegExp(`12 ${label}`))).toBeVisible();
					await expectBarClearOfContent(
						page,
						locale === 'fr'
							? 'Sélectionner Organisation 39'
							: 'Select Organisation 39',
					);
				});
			}
		}
	},
);
