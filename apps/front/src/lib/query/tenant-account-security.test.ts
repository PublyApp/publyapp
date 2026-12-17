import { describe, expect, test } from 'vitest';

import { buildChangePasswordBody } from './tenant-account-security';

describe('buildChangePasswordBody', () => {
	test('carries only the two passwords, as untyped strings', () => {
		const body = buildChangePasswordBody({
			tenantId: 'tenant-1',
			currentPassword: 'old-password-1',
			newPassword: 'a-brand-new-password',
		});

		expect(Object.keys(body).sort()).toEqual([
			'currentPassword',
			'newPassword',
		]);
		expect(JSON.stringify(body)).toContain('a-brand-new-password');
		expect(JSON.stringify(body)).not.toContain('tenant-1');
	});
});
