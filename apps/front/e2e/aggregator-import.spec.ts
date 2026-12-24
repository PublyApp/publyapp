import { expect, test } from '@playwright/test';

import { API_BASE_URL, isApiPath } from './helpers/api';
import {
	loginAsTenantUser,
	setLocaleCookie,
	TENANT_ADMIN_CREDENTIALS,
} from './helpers/login';

const INTEGRATIONS_URL = '/tenant/settings/integrations';
const PAGE_ID = 'zr-page-1';
const ACCOUNT_ID = '0197b8f0-4444-7ddd-8ddd-dddddddddddd';

const json = (body: unknown) => ({
	status: 200,
	contentType: 'application/json',
	body: JSON.stringify(body),
});

// Every aggregator call is answered here: the real Zernio is never reached.
test.describe(
	'aggregator import',
	{ tag: ['@tenant-workspace', '@2343'] },
	() => {
		test('the owner ticks his Facebook page, imports it, sees it via Zernio and picks it in the composer', async ({
			page,
		}) => {
			await page.context().clearCookies();
			await setLocaleCookie(page, 'fr');
			await loginAsTenantUser(page, TENANT_ADMIN_CREDENTIALS);

			let imported = false;
			let importedIds: string[] | undefined;

			await page.route(`${API_BASE_URL}/aggregators**`, async (route) => {
				const request = route.request();
				if (request.resourceType() === 'document') {
					await route.fallback();
					return;
				}
				const url = request.url();
				if (isApiPath(url, '/aggregators/zernio/import')) {
					importedIds = request.postDataJSON().aggregatorAccountIds;
					imported = true;
					await route.fulfill(
						json({
							accounts: importedIds?.map((id) => ({
								externalAccountId: id,
								status: 'active',
								failureReason: null,
							})),
						}),
					);
				} else if (isApiPath(url, '/aggregators/zernio/accounts')) {
					await route.fulfill(
						json({
							accounts: [
								{
									aggregatorAccountId: PAGE_ID,
									provider: 'facebook',
									handle: 'Page Acme',
									supported: true,
									alreadyImported: imported,
									health: 'usable',
								},
								{
									aggregatorAccountId: 'zr-insta-1',
									provider: 'instagram',
									handle: 'acme.insta',
									supported: false,
									alreadyImported: false,
									health: 'usable',
								},
							],
						}),
					);
				} else {
					await route.fulfill(
						json({
							aggregators: [
								{
									kind: 'zernio',
									displayName: 'Zernio',
									keyHelpUrl: '',
									supportedPlatforms: ['facebook'],
									connection: {
										status: 'active',
										keyHint: 'cdef',
										lastCheckedAt: null,
										lastError: null,
									},
								},
							],
						}),
					);
				}
			});
			await page.route(`${API_BASE_URL}/social-accounts**`, (route) =>
				isApiPath(route.request().url(), '/social-accounts')
					? route.fulfill(
							json({
								data: imported
									? [
											{
												id: ACCOUNT_ID,
												provider: 'facebook',
												externalAccountId: PAGE_ID,
												displayHandle: 'Page Acme',
												status: 'active',
												lastSuccessAt: null,
												lastError: null,
												projectIds: [],
												deliveryRoute: 'aggregator',
												aggregatorKind: 'zernio',
											},
										]
									: [],
								nextCursor: null,
							}),
						)
					: route.fallback(),
			);
			await page.route(
				`${API_BASE_URL}/publishing/publish-targets**`,
				(route) =>
					route.fulfill(
						json({
							items: imported
								? [{ id: ACCOUNT_ID, provider: 'facebook', label: 'Page Acme' }]
								: [],
						}),
					),
			);

			await page.goto(INTEGRATIONS_URL);
			await page
				.getByTestId('tenant-settings-aggregators')
				.getByRole('button', { name: 'Importer des comptes' })
				.click();

			const drawer = page.getByTestId('aggregator-import-drawer');
			await expect(drawer.getByText('Page Acme')).toBeVisible();
			// Instagram cannot be published yet: listed with its reason, never tickable.
			await expect(
				drawer.getByTestId('aggregator-account-select-zr-insta-1'),
			).toBeDisabled();
			const submit = drawer.getByTestId('aggregator-import-submit');
			await expect(submit).toBeDisabled();

			await drawer.getByLabel('Sélectionner Page Acme').click();
			await expect(submit).toHaveText('Importer (1)');
			await submit.click();

			await expect(page.getByText('Importé : Page Acme.')).toBeVisible();
			expect(importedIds).toEqual([PAGE_ID]);
			await expect(drawer.getByText('Déjà importé')).toBeVisible();
			await expect(
				drawer.getByTestId(`aggregator-account-select-${PAGE_ID}`),
			).toBeDisabled();
			await page.keyboard.press('Escape');

			const table = page.getByTestId('tenant-settings-social-accounts-table');
			await expect(table.getByText('Page Acme')).toBeVisible();
			// The badge exists twice (network column, and the phone line under the
			// name hidden from 768 px up): only the visible copy counts.
			await expect(
				table.getByText('via Zernio').filter({ visible: true }),
			).toBeVisible();

			await page.goto('/tenant/posts/drafts');
			await expect(page.getByTestId('tenant-posts-drafts-page')).toBeVisible();
			await page.getByTestId('tenant-posts-new-post').click();
			const target = page.getByTestId(
				`tenant-posts-publish-target-${ACCOUNT_ID}`,
			);
			await expect(target).toBeAttached();
			await target.check({ force: true });
			await expect(target).toBeChecked();
		});
	},
);
