import { expect, test, type Page } from '@playwright/test';

import { isApiPath } from './helpers/api';
import { loginAsStaffAdmin } from './helpers/login';

const STAFF_TENANTS_PATH = '/staff/tenants';
const TABLE = 'staff-tenants-table';

// Real UUIDs: Kiota drops rows whose id is not one.
const TENANT_ID = '0197b8f0-3333-7ccc-8ccc-cccccccccccc';
const TENANT_NAME = 'Initech Suspended Co';

const tenantRow = (page: Page, name: string) => page.getByRole('row', { name });

/** A stateful API double: the organisation is live until DELETE archives it,
 * listed only when `include_deleted=true` while archived, and POST /restore
 * brings it back. Returns the requests the restore flow made. */
const mockArchiveRestoreFlow = async (page: Page) => {
	let archived = false;
	const calls: string[] = [];

	await page.route('**/staff/tenants**', async (route) => {
		const request = route.request();
		const url = request.url();
		const { pathname, searchParams } = new URL(url);

		if (request.method() === 'GET' && isApiPath(url, STAFF_TENANTS_PATH)) {
			const includeDeleted = searchParams.get('include_deleted') === 'true';
			calls.push(`GET include_deleted=${includeDeleted}`);
			const visible = !archived || includeDeleted;
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					data: visible
						? [
								{
									id: TENANT_ID,
									name: TENANT_NAME,
									status: 'Suspended',
									usersCount: 2,
									maxUsers: 10,
									deletedAt: archived ? '2026-11-01T10:00:00Z' : null,
								},
							]
						: [],
					nextCursor: null,
				}),
			});
			return;
		}

		if (request.method() === 'DELETE' && pathname.endsWith(TENANT_ID)) {
			archived = true;
			calls.push('DELETE');
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({}),
			});
			return;
		}

		if (
			request.method() === 'POST' &&
			pathname.endsWith(`${TENANT_ID}/restore`)
		) {
			archived = false;
			calls.push('POST restore');
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({}),
			});
			return;
		}

		await route.fallback();
	});

	return calls;
};

test.describe(
	'staff tenants archive then restore',
	{ tag: ['@staff-tenants', '@1486'] },
	() => {
		test('an archived organisation leaves the list, shows under Archives and comes back after a restore', async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1280, height: 900 });
			await loginAsStaffAdmin(page);
			const calls = await mockArchiveRestoreFlow(page);

			await page.goto('/staff/tenants');
			await expect(tenantRow(page, TENANT_NAME)).toBeVisible();

			// Archive: delete the suspended organisation from its row actions.
			await page.getByTestId(`${TABLE}-actions-${TENANT_ID}`).click();
			await page.getByRole('menuitem', { name: 'Delete' }).click();
			await page.getByRole('button', { name: 'Delete' }).last().click();
			await expect(tenantRow(page, TENANT_NAME)).toHaveCount(0);

			// Archives filter: the archived row is listed again with its badge.
			const archivedRequest = page.waitForRequest(
				(request) =>
					request.method() === 'GET' &&
					isApiPath(request.url(), STAFF_TENANTS_PATH) &&
					new URL(request.url()).searchParams.get('include_deleted') === 'true',
			);
			await page
				.getByTestId('app-shell-secondary-panel')
				.getByRole('button', { name: 'Archived' })
				.click();
			await archivedRequest;
			await expect(page).toHaveURL(/[?&]archived=archived(?:&|$)/);
			await expect(tenantRow(page, TENANT_NAME)).toBeVisible();
			await expect(
				tenantRow(page, TENANT_NAME).getByText('Archived'),
			).toBeVisible();

			// Restore from the row actions.
			await page.getByTestId(`${TABLE}-actions-${TENANT_ID}`).click();
			await page.getByRole('menuitem', { name: 'Restore' }).click();
			await page.getByRole('button', { name: 'Restore' }).last().click();

			await expect.poll(() => calls).toContain('POST restore');
			expect(calls.indexOf('DELETE')).toBeLessThan(
				calls.indexOf('POST restore'),
			);
		});
	},
);
