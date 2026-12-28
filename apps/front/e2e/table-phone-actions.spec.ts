import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import {
	TENANT_ADMIN_CREDENTIALS,
	loginAsStaffAdmin,
	loginAsTenantUser,
} from './helpers/login';

/**
 * Tables with a row menu, a selection box or buttons are cards on a phone:
 * the menu and the box are on the card, a tap on them never opens the row, the
 * confirmation window names its row and focus comes back to the menu button.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const mockList = async (page: Page, path: RegExp, body: unknown) => {
	await page.route('**/*', async (route) => {
		const request = route.request();
		if (
			request.method() !== 'GET' ||
			!['fetch', 'xhr'].includes(request.resourceType()) ||
			!path.test(new URL(request.url()).pathname) ||
			!isApiPath(request.url(), new URL(request.url()).pathname)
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

const staffTenant = async (page: Page) => {
	await page.goto('/staff/tenants');
	return firstHref(page, new RegExp(`^/staff/tenants/${UUID}$`));
};

/** Opens a row's menu, picks `item`, checks the window names `row`, cancels. */
const actFromMenu = async (
	page: Page,
	{ row, item, window }: { row: string; item: string; window: string },
) => {
	const url = page.url();
	const trigger = page.getByRole('button', { name: `Actions for ${row}` });
	await trigger.click();
	await page.getByRole('menuitem', { name: item }).click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toContainText(window);
	await dialog.getByRole('button', { name: /^(Cancel|Keep)/ }).click();
	await expect(dialog).toHaveCount(0);
	await expect(trigger).toBeFocused();
	expect(page.url()).toBe(url);
};

const noSidewaysScroll = async (page: Page) =>
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth,
		),
	).toBe(false);

test.describe(
	'tables with actions on a phone',
	{ tag: ['@tenant-workspace', '@2380'] },
	() => {
		test.beforeEach(async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
		});

		test('staff members: select a card, remove asks for the person by name', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			const tenant = await staffTenant(page);
			await mockList(page, /\/staff\/tenants\/[^/]+\/users$/, {
				data: [
					{
						id: '0190aaaa-0000-7000-8000-000000000001',
						userAccountId: '0190aaaa-0000-7000-8000-000000000002',
						email: 'ada@example.com',
						firstName: 'Ada',
						lastName: 'Lovelace',
						isFullAccess: false,
						roles: ['Editor'],
						roleItems: [],
						status: 'Active',
					},
				],
				nextCursor: null,
			});
			await page.goto(`${tenant}/users`);

			await expect(
				page.getByTestId('staff-tenant-users-table-phone-cards'),
			).toBeVisible();
			await page.getByRole('checkbox', { name: 'Select Ada Lovelace' }).click();
			await expect(page.getByTestId('floating-selection-bar')).toContainText(
				'1 selected',
			);
			await noSidewaysScroll(page);
			await actFromMenu(page, {
				row: 'Ada Lovelace',
				item: 'Remove from organization',
				window: 'Ada Lovelace',
			});
		});

		test('staff invitations: revoke asks for the address by name', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			const tenant = await staffTenant(page);
			await mockList(page, /\/staff\/tenants\/[^/]+\/invitations$/, {
				data: [
					{
						id: '0190bbbb-0000-7000-8000-000000000001',
						email: 'new.person@example.com',
						scope: 'tenant',
						roleName: null,
						roles: [],
						status: 'Pending',
						expiresAt: '2099-01-01T00:00:00Z',
						createdAt: '2026-01-01T00:00:00Z',
						invitedByName: 'Grace Hopper',
					},
				],
				nextCursor: null,
			});
			await page.goto(`${tenant}/invitations`);

			await expect(
				page.getByTestId('staff-tenant-invitations-table-phone-cards'),
			).toBeVisible();
			await expect(page.getByText('Grace Hopper')).toBeVisible();
			await actFromMenu(page, {
				row: 'new.person@example.com',
				item: 'Revoke',
				window: 'new.person@example.com',
			});
		});

		test('staff roles: a tap on the menu or the box does not open the role, the card does', async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			const tenant = await staffTenant(page);
			await mockList(page, /\/staff\/tenants\/[^/]+\/roles$/, {
				data: [
					{
						id: '0190cccc-0000-7000-8000-000000000001',
						name: 'Editor',
						description: 'Writes posts',
						isDefault: false,
						isFullAccess: false,
						userAccountCount: 4,
						permissionsCount: 12,
					},
				],
				nextCursor: null,
			});
			await page.goto(`${tenant}/roles?view=table`);
			const url = page.url();

			await expect(
				page.getByTestId('staff-tenant-roles-grid-phone-cards'),
			).toBeVisible();
			await page.getByRole('checkbox', { name: 'Select Editor' }).click();
			await page.getByRole('button', { name: 'Actions for Editor' }).click();
			await expect(page.getByRole('menu')).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(page.getByRole('menu')).toHaveCount(0);
			expect(page.url()).toBe(url);

			await page.getByRole('link', { name: 'Open Editor' }).click();
			await expect(page).toHaveURL(new RegExp(`/roles/0190cccc`));
		});

		test("a person's organisations: remove asks for the organisation by name", async ({
			page,
		}) => {
			await loginAsStaffAdmin(page);
			const person = '0197b8f0-6666-7ccc-8ccc-cccccccccccc';
			await mockList(page, /\/staff\/tenant-users\/[^/]+$/, {
				id: person,
				email: 'member@acme.example',
				firstName: 'Ada',
				lastName: 'Lovelace',
				status: 'Active',
				avatarUrl: null,
				companyCount: 1,
				createdAt: '2026-07-01T09:00:00Z',
				updatedAt: null,
			});
			await mockList(page, /\/staff\/tenant-users\/[^/]+\/companies$/, {
				data: [
					{
						tenantId: '0190dddd-0000-7000-8000-000000000001',
						tenantName: 'Acme Corporation',
						isFullAccess: true,
						status: 'Active',
						createdAt: '2026-01-01T00:00:00Z',
					},
				],
				nextCursor: null,
			});
			await page.goto(`/staff/tenant-users/details/${person}/organizations`);

			await expect(
				page.getByTestId('tenant-user-companies-table-phone-cards'),
			).toBeVisible();
			await page.getByRole('checkbox', { name: /^Select 0190dddd/ }).click();
			await expect(page.getByTestId('floating-selection-bar')).toContainText(
				'1 selected',
			);
			await actFromMenu(page, {
				row: 'Acme Corporation',
				item: 'Remove from organization',
				window: 'Acme Corporation',
			});
		});

		test('history: the failed publication keeps its Retry button on the card', async ({
			page,
		}) => {
			await mockList(page, /\/publishing\/publications$/, {
				data: [
					{
						id: '0190eeee-0000-7000-8000-000000000001',
						postId: '0190eeee-0000-7000-8000-000000000002',
						socialAccountId: '0190eeee-0000-7000-8000-000000000003',
						accountLabel: '@service.communication.regionale@mastodon.social',
						accountProvider: 'mastodon',
						postExcerpt: 'A post that did not go out',
						status: 'failed',
						failureCategory: 'retry_later',
						attempts: 2,
						accountUsable: true,
						superseded: false,
						customized: false,
						updatedAt: '2026-01-01T10:00:00Z',
						segmentsPublished: 0,
						segmentsTotal: 1,
					},
				],
				nextCursor: null,
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/posts/history');

			await expect(
				page.getByTestId('tenant-posts-history-table-phone-cards'),
			).toBeVisible();
			const retry = page.getByRole('button', { name: 'Retry' });
			await expect(retry).toBeVisible();
			expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(44);
			await noSidewaysScroll(page);
		});

		test('drafts: bin asks for the draft by name', async ({ page }) => {
			await mockList(page, /\/posts$/, {
				data: [
					{
						id: '0190ffff-0000-7000-8000-000000000001',
						projectId: null,
						status: 'draft',
						bodyPreview: 'A draft about the spring campaign',
						createdByUserId: '0190ffff-0000-7000-8000-000000000002',
						createdAt: '2026-01-01T10:00:00Z',
						updatedAt: '2026-01-02T10:00:00Z',
						image: null,
						images: [],
					},
				],
				nextCursor: null,
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/posts/drafts');

			await expect(
				page.getByTestId('tenant-posts-drafts-table-phone-cards'),
			).toBeVisible();
			await actFromMenu(page, {
				row: 'A draft about the spring campaign',
				item: 'Move to bin',
				window: 'A draft about the spring campaign',
			});
		});
	},
);
