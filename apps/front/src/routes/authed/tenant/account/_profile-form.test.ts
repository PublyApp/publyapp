import { describe, expect, it } from 'vitest';

import { buildProfileUpdateInput } from './_profile-form';

const values = {
	firstName: ' Ada ',
	lastName: '  ',
	avatarUrl: 'https://x.test/a.png',
	email: 'a@x.test',
};

describe('buildProfileUpdateInput', () => {
	it('returns null when no editable field is dirty', () => {
		expect(buildProfileUpdateInput('t1', values, {})).toBe(null);
	});

	it('sends only dirty fields, trimmed, empty as null', () => {
		expect(
			buildProfileUpdateInput('t1', values, {
				firstName: true,
				lastName: true,
			}),
		).toEqual({ tenantId: 't1', firstName: 'Ada', lastName: null });
	});
});
