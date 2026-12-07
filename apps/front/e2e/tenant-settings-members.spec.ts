import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import { TENANT_ADMIN_CREDENTIALS, loginAsTenantUser } from './helpers/login';

/**
 * The tenant self-service Members page reads the two root-scope tenant
 * endpoints (`GET /users`, `GET /invitations`) and renders the roster rows.
 * The list payloads are mocked so the spec pins the page contract without
 * mutating the seeded Acme roster; the session is a real tenant-admin login.
 */
test.use({ storageState: { cookies: [], origins: [] } });

const MEMBERS_PATH = '/tenant/settings/members';
const ROLES_PATH = '/tenant/settings/roles';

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
			roles: [],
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
			roles: [],
			status: 'Pending',
			expiresAt: '2026-12-31T00:00:00Z',
			acceptedAt: null,
			createdAt: '2026-12-01T00:00:00Z',
			invitedByName: 'Admin Acme',
		},
	],
	nextCursor: null,
} as const;

const mockTenantList = async (
	page: Page,
	path: string,
	payload: { readonly data: readonly unknown[]; nextCursor: null },
) => {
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

test.describe(
	'tenant settings members',
	{ tag: ['@tenant-workspace', '@366'] },
	() => {
		test('renders the roster and the pending invitations', async ({ page }) => {
			await mockTenantList(page, '/users', membersPayload);
			await mockTenantList(page, '/invitations', invitationsPayload);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(MEMBERS_PATH);

			await expect(
				page.getByTestId('tenant-settings-members-page'),
			).toBeVisible();
			await expect(page.getByText('member@acme.example.com')).toBeVisible();
			await expect(page.getByText('invitee@acme.example.com')).toBeVisible();
			const invitationsCard = page.getByTestId(
				'tenant-settings-pending-invitations',
			);
			await expect(
				invitationsCard.getByText('Invited by Admin Acme'),
			).toBeVisible();
			// The expiry and the normalized status render in the card too.
			await expect(invitationsCard.getByText(/2026/)).toBeVisible();
			await expect(
				invitationsCard.getByText('Pending', { exact: true }),
			).toBeVisible();
		});

		test('keeps the roles surface gated', async ({ page }) => {
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(ROLES_PATH);

			await expect(
				page.getByTestId('tenant-settings-roles-empty'),
			).toBeVisible();
		});
	},
);
