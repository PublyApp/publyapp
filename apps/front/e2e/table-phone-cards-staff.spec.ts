import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe(
	'staff read-only tables on a phone',
	{ tag: ['@tenant-workspace', '@2380'] },
	() => {
		test.describe('staff screens', () => {
			const UUID =
				'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
			const activityRequests: URL[] = [];

			const firstHref = async (page: Page, pattern: RegExp) => {
				let found = '';
				await expect
					.poll(async () => {
						const hrefs = await page
							.locator('a[href]')
							.evaluateAll((links) =>
								links.map((link) => link.getAttribute('href') ?? ''),
							);
						found = hrefs.find((href) => pattern.test(href)) ?? '';
						return found;
					})
					.not.toBe('');
				return found;
			};

			const staffIds = async (page: Page) => {
				await page.goto('/staff/tenants');
				const tenant = await firstHref(
					page,
					new RegExp(`^/staff/tenants/${UUID}$`),
				);
				await page.goto(`${tenant}/roles`);
				const role = await firstHref(page, new RegExp(`/roles/${UUID}`));
				return { tenant, role: role.split('?')[0]! };
			};

			const mockActivity = async (page: Page) => {
				activityRequests.length = 0;
				await page.route('**/staff/tenants/*/activity**', async (route) => {
					const url = new URL(route.request().url());
					if (
						route.request().method() !== 'GET' ||
						url.origin !== API_BASE_URL ||
						!/\/staff\/tenants\/[^/]+\/activity$/.test(url.pathname)
					) {
						await route.fallback();
						return;
					}
					activityRequests.push(url);
					const first = !url.searchParams.has('cursor');
					await route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({
							data: Array.from({ length: 8 }, (_, index) => ({
								id: `0190cccc-0000-7000-8000-00000000000${index}`,
								action: `tenant.event.${index}`,
								userName: `Person ${index}`,
								userEmail: `person${index}@example.com`,
								ipAddress: '10.0.0.1',
								targetId: `target-${index}`,
								createdAt: new Date(
									Date.now() - index * 3_600_000,
								).toISOString(),
							})),
							nextCursor: first ? 'next' : null,
						}),
					});
				});
			};

			const mockRoleMembers = async (page: Page) => {
				await page.route(
					'**/staff/tenants/*/roles/*/users**',
					async (route) => {
						const url = new URL(route.request().url());
						if (
							route.request().method() !== 'GET' ||
							url.origin !== API_BASE_URL ||
							!/\/staff\/tenants\/[^/]+\/roles\/[^/]+\/users$/.test(
								url.pathname,
							)
						) {
							await route.fallback();
							return;
						}
						await route.fulfill({
							status: 200,
							contentType: 'application/json',
							body: JSON.stringify({
								users: [0, 1].map((index) => ({
									id: `0190dddd-0000-7000-8000-00000000000${index}`,
									userId: `0190eeee-0000-7000-8000-00000000000${index}`,
									email: `member${index}@example.com`,
									firstName: `Member`,
									lastName: `Number ${index}`,
									avatarUrl: null,
									status: 'Active',
									isFullAccess: index === 0,
									otherRoles: [],
									joinedAt: '2026-05-03T00:00:00Z',
								})),
								count: 2,
							}),
						});
					},
				);
			};

			for (const width of [360, 390]) {
				test(`activity is cards at ${width}px, sorts, and a new page starts at the top`, async ({
					page,
				}) => {
					await page.setViewportSize({ width, height: 844 });
					await loginAsStaffAdmin(page);
					const { tenant } = await staffIds(page);
					await mockActivity(page);
					await page.goto(`${tenant}/activity`);

					const cards = page.getByTestId(
						'staff-tenant-activity-table-phone-cards',
					);
					await expect(cards.getByText('tenant.event.0')).toBeVisible();
					await expect(page.getByRole('grid')).toHaveCount(0);
					expect(
						await page.evaluate(
							() => document.documentElement.scrollWidth > window.innerWidth,
						),
					).toBe(false);

					await page.getByRole('button', { name: /^Sorted by/ }).click();
					await page
						.getByRole('button', { name: 'Created at · ascending' })
						.click();
					await expect
						.poll(() => activityRequests.at(-1)?.searchParams.get('sort_order'))
						.toBe('asc');

					await page
						.getByTestId('staff-tenant-activity-table-next-page')
						.click();
					await expect(cards.getByText('tenant.event.0')).toBeInViewport();
				});
			}

			test('the members of a role are cards in the page and in the tab, with a Sort button', async ({
				page,
			}) => {
				await page.setViewportSize({ width: 390, height: 844 });
				await loginAsStaffAdmin(page);
				const { role } = await staffIds(page);
				await mockRoleMembers(page);

				await page.goto(`${role}/users`);
				const cards = page.getByTestId(
					'staff-tenant-role-members-table-phone-cards',
				);
				await expect(cards.locator(':scope > *').first()).toBeVisible();
				await expect(page.getByRole('grid')).toHaveCount(0);
				await page.getByRole('button', { name: /^Sorted by/ }).click();
				await page.getByRole('button', { name: 'Status · descending' }).click();
				await expect(page).toHaveURL(/sortId=status/);

				await page.goto(`${role}/members`);
				await expect(cards.locator(':scope > *').first()).toBeVisible();
				await expect(page.getByRole('grid')).toHaveCount(0);
				await page.getByRole('button', { name: /^Sorted by/ }).click();
				await page.getByRole('button', { name: 'Status · descending' }).click();
				await expect(
					page.getByRole('button', { name: /^Sorted by Status/ }),
				).toBeVisible();
			});
		});
	},
);
