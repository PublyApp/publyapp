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
 * listed only under `status=archived` while archived, and POST /restore
 * brings it back. Returns the requests the restore flow made. */
const mockArchiveRestoreFlow = async (page: Page) => {
	let archived = false;
	const calls: string[] = [];

	// Only the three calls of this flow are answered; anything else under
	// /staff/tenants falls through to the real API.
	// '**' (not a predicate) so the design-system guard can check the glob;
	// the handler itself narrows to the three paths below.
	await page.route(`**${STAFF_TENANTS_PATH}**`, async (route) => {
		const request = route.request();
		const url = request.url();
		const isFlowPath =
			isApiPath(url, STAFF_TENANTS_PATH) ||
			isApiPath(url, `${STAFF_TENANTS_PATH}/${TENANT_ID}`) ||
			isApiPath(url, `${STAFF_TENANTS_PATH}/${TENANT_ID}/restore`);
		if (!isFlowPath) {
			await route.fallback();
			return;
		}
		const { pathname, searchParams } = new URL(request.url());
		const method = request.method();

		if (method === 'GET' && pathname === STAFF_TENANTS_PATH) {
			const asksArchived = (searchParams.get('status') ?? '')
				.split(',')
				.includes('archived');
			calls.push(`GET archived=${asksArchived}`);
			const visible = archived ? asksArchived : !asksArchived;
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

		if (method === 'DELETE') {
			archived = true;
			calls.push('DELETE');
		} else if (method === 'POST') {
			archived = false;
			calls.push('POST restore');
		} else {
			await route.fallback();
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({}),
		});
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

			// « Archived » status: the page asks the API for status=archived and
			// lists the archived row again, with its badge.
			const archivedRequest = page.waitForRequest(
				(request) =>
					request.method() === 'GET' &&
					isApiPath(request.url(), STAFF_TENANTS_PATH) &&
					(new URL(request.url()).searchParams.get('status') ?? '')
						.split(',')
						.includes('archived'),
			);
			await page
				.getByTestId('app-shell-secondary-panel')
				.getByRole('button', { name: 'Archived' })
				.click();
			await archivedRequest;
			await expect(page).toHaveURL(/[?&]status=archived(?:&|$)/);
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
