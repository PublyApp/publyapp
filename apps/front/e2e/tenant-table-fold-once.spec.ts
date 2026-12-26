import { expect, test, type Page } from '@playwright/test';

import { API_BASE_URL, isApiPath } from './helpers/api';
import { TENANT_ADMIN_CREDENTIALS, loginAsTenantUser } from './helpers/login';

/**
 * A value that a narrow table folds under the name is shown exactly once, in
 * its column or under the name, at every width: the fold and the column follow
 * one decision.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const ROLE_ID = '33333333-3333-3333-3333-333333333333';
const WIDTHS = [740, 768, 820, 900, 1000, 1024, 1280];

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

const membersPayload = {
	data: [
		{
			id: '11111111-1111-1111-1111-111111111111',
			userAccountId: 'aaaaaaaa-1111-1111-1111-111111111111',
			email: 'member@acme.example.com',
			firstName: 'Mia',
			lastName: 'Member',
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
			],
		},
	],
	nextCursor: null,
} as const;

const invitationsPayload = {
	data: [
		{
			id: '22222222-2222-2222-2222-222222222222',
			email: 'invitee@acme.example.com',
			scope: 'Tenant',
			roles: [{ id: ROLE_ID, name: 'Content editor', isFullAccess: false }],
			status: 'Pending',
			expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
			acceptedAt: null,
			createdAt: '2026-12-01T00:00:00Z',
			invitedByName: 'Admin Acme',
		},
	],
	nextCursor: null,
} as const;

const accountsPayload = {
	data: [
		{
			id: '0197b8f0-3333-7ccc-8ccc-cccccccccccc',
			provider: 'bluesky',
			externalAccountId: 'did:plc:e2e000000000000000000000',
			displayHandle: '@e2e.bsky.social',
			status: 'active',
			credentialType: 'app_password',
			lastSuccessAt: new Date().toISOString(),
			lastError: null,
			projectIds: [],
		},
	],
	nextCursor: null,
};

const visibleCount = (page: Page, text: string) =>
	page.getByText(text, { exact: true }).filter({ visible: true }).count();

test.describe(
	'tenant tables show a folded value once',
	{ tag: ['@tenant-workspace', '@3043'] },
	() => {
		for (const width of WIDTHS) {
			test(`members, invitations and integrations at ${width}px`, async ({
				page,
			}) => {
				await mockApi(page, '/users', membersPayload);
				await mockApi(page, '/invitations', invitationsPayload);
				await page.route(`${API_BASE_URL}/social-accounts**`, (route) =>
					route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify(accountsPayload),
					}),
				);
				await page.setViewportSize({ width, height: 900 });
				await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);

				await page.goto('/tenant/settings/members');
				await expect(page.getByText('member@acme.example.com')).toBeVisible();
				expect(await visibleCount(page, 'Content editor')).toBe(1);

				await page.goto('/tenant/settings/members?tab=invitations');
				await expect(page.getByText('invitee@acme.example.com')).toBeVisible();
				expect(await visibleCount(page, 'Content editor')).toBe(1);
				const buttons = page.getByTestId('tenant-invitation-action-cancel');
				const menu = page.getByTestId(
					'tenant-invitation-actions-22222222-2222-2222-2222-222222222222',
				);
				expect(
					(await buttons.filter({ visible: true }).count()) +
						(await menu.filter({ visible: true }).count()),
				).toBe(1);

				await page.goto('/tenant/settings/integrations');
				await expect(page.getByText('@e2e.bsky.social')).toBeVisible();
				expect(await visibleCount(page, 'Bluesky')).toBe(1);
			});
		}
	},
);
