import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe(
	'sign-in with an accented address',
	{ tag: ['@auth', '@3033'] },
	() => {
		test('the browser neither blocks nor rewrites the address', async ({
			page,
		}) => {
			const address = 'rené.lefèvre@société.fr';
			const sent: string[] = [];
			page.on('request', (request) => {
				const body = request.postData();
				if (request.method() === 'POST' && body?.includes('password')) {
					sent.push(decodeURIComponent(body));
				}
			});

			await page.goto('/login');
			await page.locator('input[name="email"]').fill(address);
			await page.locator('input[name="password"]').fill('Not-The-Password-1!');
			await page.getByRole('button', { name: /sign in/i }).click();

			await expect.poll(() => sent.length).toBeGreaterThan(0);
			expect(sent.join('\n')).toContain(address);
			expect(sent.join('\n')).not.toContain('xn--');
		});
	},
);
