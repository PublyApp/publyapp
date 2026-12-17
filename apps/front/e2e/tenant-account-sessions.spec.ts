import { expect, test } from '@playwright/test';

import { isApiPath } from './helpers/api';
import {
	loginAsTenantUser,
	SINGLE_TENANT_USER_CREDENTIALS,
} from './helpers/login';

// A real tenant login, then only the three own-sessions routes are mocked: the
// seeded user has one session, and the page needs several. The page is reached
// by a client-side click so the loader and the page both read through the mocks.
test.use({ storageState: { cookies: [], origins: [] } });

const CURRENT_ID = '0197b8f0-1111-7aaa-8aaa-aaaaaaaaaaaa';
const PHONE_ID = '0197b8f0-2222-7bbb-8bbb-bbbbbbbbbbbb';
const LINUX_ID = '0197b8f0-3333-7ccc-8ccc-cccccccccccc';

const agoMs = (ms: number) => new Date(Date.now() - ms).toISOString();

const CURRENT = {
	id: CURRENT_ID,
	isCurrent: true,
	createdAt: agoMs(3_600_000),
	lastSeenAt: agoMs(0),
	userAgent:
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};
const PHONE = {
	id: PHONE_ID,
	isCurrent: false,
	createdAt: agoMs(86_400_000),
	lastSeenAt: agoMs(7_200_000),
	userAgent:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
};
const LINUX = {
	id: LINUX_ID,
	isCurrent: false,
	createdAt: agoMs(5 * 86_400_000),
	lastSeenAt: agoMs(3 * 86_400_000),
	userAgent:
		'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0',
};

test.describe(
	'tenant account security: own sessions',
	{ tag: ['@tenant-workspace', '@1503'] },
	() => {
		test('lists the sessions with the current one marked', async ({ page }) => {
			const sessions = [CURRENT, PHONE, LINUX];

			await page.route('**/account/sessions**', async (route) => {
				const request = route.request();
				const url = request.url();
				const method = request.method();

				if (method === 'GET' && isApiPath(url, '/account/sessions')) {
					return route.fulfill({ json: sessions });
				}
				return route.fallback();
			});

			await loginAsTenantUser(page, SINGLE_TENANT_USER_CREDENTIALS);
			await page
				.getByTestId('app-shell-secondary-panel')
				.getByRole('link', { name: /Security|Sécurité/ })
				.click();

			const card = page.getByTestId('tenant-account-sessions');
			const rows = card.getByTestId('tenant-account-session-row');
			await expect(rows).toHaveCount(3);
			await expect(rows.nth(0)).toContainText('Chrome');
			await expect(rows.nth(0)).toContainText('Windows');
			await expect(rows.nth(1)).toContainText('Safari');
			await expect(rows.nth(1)).toContainText('iPhone');
			await expect(rows.nth(2)).toContainText('Firefox');
			await expect(rows.nth(2)).toContainText('Linux');
			await expect(rows.nth(0)).toContainText(/This session|Cette session/);
		});
	},
);
