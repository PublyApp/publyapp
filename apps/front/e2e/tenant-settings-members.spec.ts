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
const INVITATIONS_PATH = `${MEMBERS_PATH}?tab=invitations`;
const ROLES_PATH = '/tenant/settings/roles';
const ROLE_ID = '33333333-3333-3333-3333-333333333333';
const REVIEWERS_ID = '55555555-5555-5555-5555-555555555555';

const rolesPayload = {
	data: [
		{
			id: ROLE_ID,
			name: 'Content editor',
			description: null,
			icon: null,
			tone: null,
			isDefault: false,
			isFullAccess: false,
			// The API says whether the signed-in member may give this role.
			mayGive: true,
			userAccountCount: 3,
			permissionsCount: 1,
		},
	],
	nextCursor: null,
} as const;

const catalogPayload = {
	posts: {
		view: { key: 'tenant.posts.view', name: 'View posts', description: null },
		publish: {
			key: 'tenant.posts.publish',
			name: 'Publish posts',
			description: null,
		},
	},
} as const;

const mockTenantJson = async (page: Page, path: string, payload: unknown) => {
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

test.describe(
	'tenant settings members',
	{ tag: ['@tenant-workspace', '@366', '@1476'] },
	() => {
		test('two tabs: the roster by default, the pending invitations in the URL, kept by a reload and by Back', async ({
			page,
		}) => {
			await mockTenantJson(page, '/users', membersPayload);
			await mockTenantJson(page, '/invitations', invitationsPayload);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(MEMBERS_PATH);

			await expect(
				page.getByTestId('tenant-settings-members-page'),
			).toBeVisible();
			await expect(page.getByText('member@acme.example.com')).toBeVisible();
			await expect(page.getByText('invitee@acme.example.com')).toHaveCount(0);

			// Keyboard: the arrow moves between the tabs, Enter opens one.
			const tabs = page.getByRole('tablist', { name: 'Members', exact: true });
			const invitationsTab = tabs.getByRole('tab', {
				name: /Pending invitations\s*1/,
			});
			await tabs.getByRole('tab', { name: /Active members\s*1/ }).focus();
			await page.keyboard.press('ArrowRight');
			await expect(invitationsTab).toBeFocused();
			await page.keyboard.press('Enter');
			await expect(page).toHaveURL(/\?tab=invitations$/);
			await expect(page.getByText('invitee@acme.example.com')).toBeVisible();
			await expect(page.getByText('member@acme.example.com')).toHaveCount(0);

			await page.reload();
			await expect(invitationsTab).toHaveAttribute('aria-selected', 'true');
			const invitationsCard = page.getByTestId(
				'tenant-settings-pending-invitations',
			);
			await expect(invitationsCard.getByText('Admin Acme')).toBeVisible();
			// The expiry reads as the status of a pending invitation.
			await expect(
				invitationsCard.locator('.publy-status-pill:visible', {
					hasText: /Expires in/,
				}),
			).toBeVisible();

			await page.goBack();
			await expect(page).toHaveURL(new RegExp(`${MEMBERS_PATH}$`));
			await expect(page.getByText('member@acme.example.com')).toBeVisible();
		});

		test('the Roles tab is real: the list and a read-only matrix', async ({
			page,
		}) => {
			await mockTenantJson(page, '/roles', rolesPayload);
			await mockTenantJson(page, `/roles/${ROLE_ID}`, {
				role: rolesPayload.data[0],
				permissionKeys: ['tenant.posts.view'],
			});
			await mockTenantJson(page, '/permissions/catalog', catalogPayload);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(ROLES_PATH);

			await expect(
				page.getByTestId('tenant-settings-roles-page'),
			).toBeVisible();
			await page.getByTestId(`tenant-role-link-${ROLE_ID}`).click();

			const matrix = page.getByTestId('tenant-settings-role-permissions');
			await expect(matrix).toBeVisible();
			await expect(
				matrix
					.getByTestId('tenant-permission-row-tenant.posts.view')
					.locator('[data-granted]'),
			).toHaveAttribute('data-granted', 'true');
			await expect(
				matrix
					.getByTestId('tenant-permission-row-tenant.posts.publish')
					.locator('[data-granted]'),
			).toHaveAttribute('data-granted', 'false');
		});

		test('a full-access role shows the full-access note, not a matrix', async ({
			page,
		}) => {
			const owner = {
				...rolesPayload.data[0],
				name: 'Owner',
				isFullAccess: true,
			};
			await mockTenantJson(page, '/roles', { data: [owner], nextCursor: null });
			await mockTenantJson(page, `/roles/${ROLE_ID}`, {
				role: owner,
				permissionKeys: [],
			});
			await mockTenantJson(page, '/permissions/catalog', catalogPayload);
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(`${ROLES_PATH}?role=${ROLE_ID}`);

			await expect(
				page.getByTestId('tenant-role-full-access-note'),
			).toBeVisible();
			await expect(
				page.getByTestId('tenant-permission-row-tenant.posts.view'),
			).toHaveCount(0);
		});
		test('a member can be suspended from the row menu, a refusal shows its cause', async ({
			page,
		}) => {
			const member = membersPayload.data[0];
			const suspendPath = `/users/${member.id}/suspend`;
			let calls = 0;
			await mockTenantJson(page, '/users', membersPayload);
			await mockTenantJson(page, '/invitations', invitationsPayload);
			await page.route(`**${suspendPath}`, async (route) => {
				calls += 1;
				await (calls === 1
					? route.fulfill({
							status: 409,
							contentType: 'application/problem+json',
							body: JSON.stringify({
								status: 409,
								title: 'Cannot suspend the last admin from the tenant',
								translationKey: 'cannot-suspend-last-admin',
							}),
						})
					: route.fulfill({
							status: 200,
							contentType: 'application/json',
							body: JSON.stringify({ id: member.id, status: 'Suspended' }),
						}));
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(MEMBERS_PATH);

			const suspendOnce = async () => {
				await page.getByTestId(`tenant-member-actions-${member.id}`).click();
				await page.getByTestId('tenant-member-action-suspend').click();
				await page
					.getByRole('alertdialog')
					.getByRole('button', { name: 'Suspend', exact: true })
					.click();
			};

			await suspendOnce();
			await expect(page.getByText(/last admin/i).first()).toBeVisible();
			await suspendOnce();
			await expect.poll(() => calls).toBe(2);
		});

		test('a member can be invited: search a role, send, a refusal shows on the e-mail field', async ({
			page,
		}) => {
			let sent = 0;
			let invitationReads = 0;
			let invitedBody: { email?: string } | null = null;
			await mockTenantJson(page, '/users', membersPayload);
			await page.route('**/invitations**', async (route) => {
				if (
					route.request().method() !== 'GET' ||
					!isApiPath(route.request().url(), '/invitations')
				) {
					await route.fallback();
					return;
				}
				invitationReads += 1;
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						...invitationsPayload,
						data: [
							...invitationsPayload.data,
							...(sent > 1
								? [{ ...invitationsPayload.data[0], id: ROLE_ID }]
								: []),
						],
					}),
				});
			});
			await page.route('**/roles?**', async (route) => {
				const q = new URL(route.request().url()).searchParams.get('q') ?? '';
				const rows = [
					...rolesPayload.data,
					{
						...rolesPayload.data[0],
						id: '55555555-5555-5555-5555-555555555555',
						name: 'Reviewers',
					},
				].filter((role) => role.name.toLowerCase().includes(q.toLowerCase()));
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ data: rows, nextCursor: null }),
				});
			});
			await page.route('**/users/invite', async (route) => {
				sent += 1;
				invitedBody = route.request().postDataJSON();
				await (sent === 1
					? route.fulfill({
							status: 409,
							contentType: 'application/problem+json',
							body: JSON.stringify({
								status: 409,
								title: 'Pending invitation exists for this tenant',
								detail: 'A pending invitation already exists for this email',
								translationKey: 'pending-invitation-exists',
							}),
						})
					: route.fulfill({
							status: 201,
							contentType: 'application/json',
							body: JSON.stringify({
								invitationId: '44444444-4444-4444-4444-444444444444',
								expiresAt: '2026-12-31T00:00:00Z',
							}),
						}));
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(MEMBERS_PATH);

			await page.getByTestId('tenant-invite-member').click();
			await expect(page).toHaveURL(/invite=1/);
			const drawer = page.getByTestId('invite-member-drawer');
			await drawer.getByLabel('Email address').fill('pierre@acme.example');
			await drawer.getByRole('combobox').fill('review');
			await page.getByRole('option', { name: /Reviewers/ }).click();
			await expect(
				drawer.getByRole('button', { name: /Remove Reviewers/ }),
			).toBeVisible();

			await drawer.getByRole('button', { name: 'Send invitation' }).click();
			await expect(
				drawer.getByText(/pending invitation already exists/i),
			).toBeVisible();

			const readsBefore = invitationReads;
			await drawer.getByRole('button', { name: 'Send invitation' }).click();
			await expect(drawer).toBeHidden();
			await expect(page).not.toHaveURL(/invite=1/);
			await expect.poll(() => invitationReads).toBeGreaterThan(readsBefore);
			expect(invitedBody).toMatchObject({ email: 'pierre@acme.example' });
			// The tab stays; its neighbour's count says where the invitation went.
			await expect(
				page.getByRole('tab', { name: /Pending invitations\s*2/ }),
			).toHaveAttribute('aria-selected', 'false');
		});

		test("a member's roles can be changed: prefilled drawer, a stale save is refused with its cause, then saved", async ({
			page,
		}) => {
			const member = membersPayload.data[0];
			let puts = 0;
			let body: { roleIds?: string[] } | null = null;
			await mockTenantJson(page, '/users', membersPayload);
			await mockTenantJson(page, '/invitations', invitationsPayload);
			await page.route('**/roles?**', async (route) => {
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						data: [
							...rolesPayload.data,
							{ ...rolesPayload.data[0], id: REVIEWERS_ID, name: 'Reviewers' },
						],
						nextCursor: null,
					}),
				});
			});
			await page.route(`**/users/${member.id}/roles`, async (route) => {
				puts += 1;
				body = route.request().postDataJSON();
				await (puts === 1
					? route.fulfill({
							status: 409,
							contentType: 'application/problem+json',
							body: JSON.stringify({
								status: 409,
								title: 'Roles changed meanwhile',
								translationKey: 'member-roles-changed',
							}),
						})
					: route.fulfill({ status: 204 }));
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(MEMBERS_PATH);

			await page.getByTestId(`tenant-member-actions-${member.id}`).click();
			await page.getByTestId('tenant-member-action-change-roles').click();
			await expect(page).toHaveURL(new RegExp(`roles=${member.id}`));
			const drawer = page.getByTestId('change-member-roles-drawer');
			await expect(
				drawer.getByRole('button', { name: /Remove Content editor/ }),
			).toBeVisible();

			await drawer.getByRole('combobox').fill('review');
			await page.getByRole('option', { name: /Reviewers/ }).click();
			await drawer.getByRole('button', { name: 'Save', exact: true }).click();
			await expect(
				page.getByText(/roles changed while you were editing/i).first(),
			).toBeVisible();
			await expect(drawer).toBeVisible();

			await drawer.getByRole('button', { name: 'Save', exact: true }).click();
			await expect(drawer).toBeHidden();
			await expect(page).not.toHaveURL(/roles=/);
			expect(body).toMatchObject({
				roleIds: [ROLE_ID, REVIEWERS_ID],
				expectedRoleIds: [ROLE_ID],
			});
		});

		test('a pending invitation can be resent and cancelled, a refusal shows its cause', async ({
			page,
		}) => {
			const invitation = invitationsPayload.data[0];
			const base = `/invitations/${invitation.id}`;
			let resent = 0;
			let cancelled = 0;
			await mockTenantJson(page, '/users', membersPayload);
			await mockTenantJson(page, '/invitations', invitationsPayload);
			await page.route(`**${base}/resend`, async (route) => {
				resent += 1;
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ message: 'ok', translationKey: 'ok' }),
				});
			});
			await page.route(`**${base}`, async (route) => {
				if (route.request().method() !== 'DELETE') {
					await route.fallback();
					return;
				}
				cancelled += 1;
				await (cancelled === 1
					? route.fulfill({
							status: 409,
							contentType: 'application/problem+json',
							body: JSON.stringify({
								status: 409,
								title: 'This invitation has already been accepted',
								translationKey: 'invitation-token-already-accepted',
							}),
						})
					: route.fulfill({
							status: 200,
							contentType: 'application/json',
							body: JSON.stringify({ message: 'ok', translationKey: 'ok' }),
						}));
			});
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);
			await page.goto(INVITATIONS_PATH);

			await page.getByTestId('tenant-invitation-action-resend').click();
			await expect.poll(() => resent).toBe(1);

			const cancelOnce = async () => {
				await page.getByTestId('tenant-invitation-action-cancel').click();
				await page
					.getByRole('alertdialog')
					.getByRole('button', { name: 'Cancel invitation' })
					.click();
			};
			await cancelOnce();
			await expect(
				page.getByText(/already been accepted/i).first(),
			).toBeVisible();
			await cancelOnce();
			await expect.poll(() => cancelled).toBe(2);
		});
	},
);
