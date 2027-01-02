import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import { TENANT_ADMIN_CREDENTIALS, loginAsTenantUser } from './helpers/login';

/**
 * The history, the drafts and the settings tables are cards on a phone: each
 * row's menu or button is on its card, the window names what it acts on and
 * focus comes back to the button that opened it, and the page never scrolls
 * sideways at 390 or 360 px, long names included.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const ROLE_ID = '33333333-3333-3333-3333-333333333333';
const REVIEWER_ID = '55555555-5555-5555-5555-555555555555';
const LONG_WORD = 'Anticonstitutionnellement'.repeat(3);

const mockApi = async (page: Page, path: string, payload: unknown) => {
	await page.route(`**${path}**`, async (route) => {
		if (
			route.request().method() !== 'GET' ||
			!isApiPath(route.request().url(), path)
		) {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(payload),
		});
	});
};

const list = (data: unknown[]) => ({ data, nextCursor: null });

const noSidewaysScroll = async (page: Page) => {
	for (const width of [390, 360]) {
		await page.setViewportSize({ width, height: 844 });
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth > window.innerWidth,
			),
			`sideways scroll at ${width}px`,
		).toBe(false);
	}
	await page.setViewportSize({ width: 390, height: 844 });
};

/** Picks `item` from the row menu `row`, checks the window names `window`,
 * cancels it and checks focus is back on the menu button. */
const actFromMenu = async (
	page: Page,
	{ row, item, window }: { row: string; item: string; window: string },
) => {
	const url = page.url();
	const trigger = page.getByRole('button', { name: `Actions for ${row}` });
	await trigger.click();
	// Members are a sheet (rows carry no menuitem role); the other rows are
	// still a menu with menuitems at this stage.
	await page
		.getByRole('menuitem', { name: item })
		.or(
			page
				.locator(
					'[data-slot="responsive-menu-content"][data-mode="sheet"] [data-slot="responsive-menu-item"]',
				)
				.filter({ hasText: item }),
		)
		.first()
		.click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toContainText(window);
	await dialog
		.getByRole('button', { name: /^(Cancel|Keep the invitation)$/ })
		.click();
	await expect(dialog).toHaveCount(0);
	await expect(trigger).toBeFocused();
	expect(page.url()).toBe(url);
};

const member = {
	id: '11111111-1111-1111-1111-111111111111',
	userAccountId: 'aaaaaaaa-1111-1111-1111-111111111111',
	email: 'member@acme.example.com',
	firstName: 'Mia',
	lastName: LONG_WORD,
	avatarUrl: null,
	status: 'Active',
	isFullAccess: false,
	roles: ['Content editor'],
	roleItems: [
		{
			id: ROLE_ID,
			name: 'Content editor',
			isDefault: false,
			isFullAccess: false,
		},
		{
			id: REVIEWER_ID,
			name: 'Approver',
			isDefault: false,
			isFullAccess: false,
		},
	],
};

test.describe(
	'history, drafts and settings tables on a phone',
	{ tag: ['@tenant-workspace', '@2380'] },
	() => {
		test.beforeEach(async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
		});

		test('history: one post on two accounts is two cards, the window names the account', async ({
			page,
		}) => {
			const publication = {
				id: '0190aaaa-0000-7000-8000-000000000001',
				postId: '0190aaaa-0000-7000-8000-0000000000a1',
				socialAccountId: '0190aaaa-0000-7000-8000-0000000000b1',
				accountLabel: '@ada.example',
				accountProvider: 'bluesky',
				postExcerpt: `Launch ${LONG_WORD}`,
				status: 'failed',
				failureCategory: 'needs_review',
				lastError: `https://${'a'.repeat(150)}.example/refused`,
				accountUsable: true,
				attempts: 1,
				superseded: false,
				customized: false,
				updatedAt: new Date().toISOString(),
				segmentsPublished: 0,
				segmentsTotal: 1,
			};
			await mockApi(
				page,
				'/publishing/publications',
				list([
					publication,
					{
						...publication,
						id: '0190aaaa-0000-7000-8000-000000000002',
						accountLabel: '@grace.example',
					},
				]),
			);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/posts/history');

			const cards = page.getByTestId('tenant-posts-history-table-phone-cards');
			await expect(cards).toBeVisible();
			await expect(cards.getByText('@ada.example')).toBeVisible();
			await expect(cards.getByText('@grace.example')).toBeVisible();
			await noSidewaysScroll(page);

			// The failure text itself must end inside its card (the page-scroll check cannot see it).
			const cause = cards.getByTestId('tenant-posts-publication-cause').first();
			const [causeBox, cardBox] = await Promise.all([
				cause.boundingBox(),
				cards.locator('> *').first().boundingBox(),
			]);
			expect(causeBox!.x + causeBox!.width).toBeLessThanOrEqual(
				cardBox!.x + cardBox!.width,
			);

			const url = page.url();
			const mark = cards.getByRole('button', { name: 'Mark as published' });
			await mark.last().click();
			const dialog = page.getByRole('alertdialog');
			await expect(dialog).toContainText('Mark as published?');
			await expect(dialog).toContainText('@grace.example');
			await dialog.getByRole('button', { name: 'Cancel' }).click();
			await expect(dialog).toHaveCount(0);
			await expect(mark.last()).toBeFocused();
			expect(page.url()).toBe(url);
		});

		test('drafts: the menu bins a draft after a window that names it', async ({
			page,
		}) => {
			await mockApi(
				page,
				'/posts',
				list([
					{
						id: '0190aaaa-0000-7000-8000-0000000000c1',
						bodyPreview: `Draft ${LONG_WORD}`,
						projectId: null,
						status: 'draft',
						createdByUserId: null,
						createdAt: new Date().toISOString(),
						updatedAt: new Date().toISOString(),
					},
				]),
			);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/posts/drafts');

			await expect(
				page.getByTestId('tenant-posts-drafts-table-phone-cards'),
			).toBeVisible();
			await noSidewaysScroll(page);
			await actFromMenu(page, {
				row: `Draft ${LONG_WORD}`.slice(0, 40),
				item: 'Move to bin',
				window: `Draft ${LONG_WORD}`.slice(0, 40),
			});
		});

		test('members: suspend names the person, the card shows every role', async ({
			page,
		}) => {
			await mockApi(page, '/users', list([member]));
			await mockApi(page, '/invitations', list([]));
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/settings/members');

			const cards = page.getByTestId(
				'tenant-settings-team-members-table-phone-cards',
			);
			await expect(cards).toBeVisible();
			await expect(cards.getByText('Content editor')).toBeVisible();
			await expect(cards.getByText('Approver')).toBeVisible();
			await noSidewaysScroll(page);
			await actFromMenu(page, {
				row: `Mia ${LONG_WORD}`,
				item: 'Suspend',
				window: `Suspend Mia ${LONG_WORD}?`,
			});
		});

		test('invitations: cancel names the address, Keep gives the focus back', async ({
			page,
		}) => {
			await mockApi(page, '/users', list([member]));
			await mockApi(
				page,
				'/invitations',
				list([
					{
						id: '22222222-2222-2222-2222-222222222222',
						email: `${LONG_WORD}@acme.example.com`,
						scope: 'Tenant',
						roles: [
							{ id: ROLE_ID, name: 'Content editor', isFullAccess: false },
							{ id: REVIEWER_ID, name: 'Approver', isFullAccess: false },
						],
						status: 'Pending',
						expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
						acceptedAt: null,
						createdAt: '2026-12-01T00:00:00Z',
						invitedByName: 'Admin Acme',
					},
				]),
			);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/settings/members?tab=invitations');

			const cards = page.getByTestId(
				'tenant-settings-pending-invitations-table-phone-cards',
			);
			await expect(cards).toBeVisible();
			await expect(cards.getByText('Approver')).toBeVisible();
			await noSidewaysScroll(page);
			await actFromMenu(page, {
				row: `${LONG_WORD}@acme.example.com`,
				item: 'Cancel invitation',
				window: `${LONG_WORD}@acme.example.com`,
			});
		});

		test('roles: a tap on the card opens the role and marks it', async ({
			page,
		}) => {
			const role = {
				id: ROLE_ID,
				name: 'Content editor',
				description: 'Writes the posts',
				icon: null,
				tone: null,
				isDefault: false,
				isFullAccess: false,
				mayGive: true,
				userAccountCount: 3,
				permissionsCount: 1,
			};
			// Enough roles that the permissions start below the first screen.
			const others = Array.from({ length: 5 }, (_, index) => ({
				...role,
				id: `66666666-6666-6666-6666-66666666666${index}`,
				name: `Other role ${index}`,
			}));
			await mockApi(page, '/roles', list([role, ...others]));
			await mockApi(page, `/roles/${ROLE_ID}`, {
				role,
				permissionKeys: ['tenant.posts.view'],
			});
			await mockApi(page, '/permissions/catalog', {
				posts: {
					view: {
						key: 'tenant.posts.view',
						name: 'View posts',
						description: null,
					},
				},
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/settings/roles');

			await expect(
				page.getByTestId('tenant-settings-roles-table-phone-cards'),
			).toBeVisible();
			await noSidewaysScroll(page);
			await page.getByRole('link', { name: 'Open Content editor' }).click();

			await expect(page).toHaveURL(new RegExp(`role=${ROLE_ID}`));
			await expect(
				page.getByRole('link', { name: 'Open Content editor' }),
			).toHaveAttribute('aria-current', 'true');
			// Below 48rem the tap brings the permissions on screen: visible alone passes off screen.
			await expect(
				page.getByTestId('tenant-settings-role-permissions'),
			).toBeInViewport();

			// A second tap on the open role brings them back on screen too.
			const card = page.getByRole('link', { name: 'Open Content editor' });
			await card.scrollIntoViewIfNeeded();
			await expect(
				page.getByTestId('tenant-settings-role-permissions'),
			).not.toBeInViewport();
			await card.click();
			await expect(
				page.getByTestId('tenant-settings-role-permissions'),
			).toBeInViewport();
		});

		test('roles: a slow role still opens at the top bar', async ({ page }) => {
			const role = {
				id: ROLE_ID,
				name: 'Content editor',
				description: null,
				icon: null,
				tone: null,
				isDefault: false,
				isFullAccess: false,
				mayGive: true,
				userAccountCount: 3,
				permissionsCount: 1,
			};
			const others = Array.from({ length: 5 }, (_, index) => ({
				...role,
				id: `66666666-6666-6666-6666-66666666666${index}`,
				name: `Other role ${index}`,
			}));
			await mockApi(page, '/roles', list([role, ...others]));
			await mockApi(page, '/permissions/catalog', {});
			await page.route(`**/roles/${ROLE_ID}**`, async (route) => {
				if (!isApiPath(route.request().url(), `/roles/${ROLE_ID}`)) {
					await route.fallback();
					return;
				}
				await new Promise((done) => setTimeout(done, 3000));
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ role, permissionKeys: [] }),
				});
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/settings/roles');
			await page.getByRole('link', { name: 'Open Content editor' }).click();

			// The role is still loading: its card already ends at the top bar.
			const permissions = page.getByTestId('tenant-settings-role-permissions');
			await expect(permissions).toBeInViewport();
			const top = (await permissions.boundingBox())?.y ?? 9999;
			expect(top).toBeGreaterThanOrEqual(64);
			expect(top).toBeLessThanOrEqual(200);
		});

		test('integrations: disconnect names the account and gives the focus back', async ({
			page,
		}) => {
			await mockApi(
				page,
				'/social-accounts',
				list([
					{
						id: '0197b8f0-3333-7ccc-8ccc-cccccccccccc',
						provider: 'bluesky',
						externalAccountId: 'did:plc:e2e000000000000000000000',
						displayHandle: `@${LONG_WORD}.bsky.social`,
						status: 'active',
						credentialType: 'app_password',
						lastSuccessAt: new Date().toISOString(),
						lastError: null,
						projectIds: [],
					},
				]),
			);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto('/tenant/settings/integrations');

			await expect(
				page.getByTestId('tenant-settings-social-accounts-table-phone-cards'),
			).toBeVisible();
			await noSidewaysScroll(page);
			await actFromMenu(page, {
				row: `@${LONG_WORD}.bsky.social`,
				item: 'Disconnect',
				window: `@${LONG_WORD}.bsky.social`,
			});
		});
	},
);
