import { describe, expect, it } from 'vitest';

import {
	AVATAR_URL_MAX_LENGTH,
	FIRST_NAME_MAX_LENGTH,
	LAST_NAME_MAX_LENGTH,
} from '@org/shared-ts/lib/user-identity-limits';

import {
	buildProfileUpdateInput,
	getAccountProfileSchema,
} from './_profile-form';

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

describe('getAccountProfileSchema', () => {
	const schema = getAccountProfileSchema((key) => key);

	it('answers too-long fields with our own sentences', () => {
		const result = schema.safeParse({
			firstName: 'a'.repeat(FIRST_NAME_MAX_LENGTH + 1),
			lastName: 'a'.repeat(LAST_NAME_MAX_LENGTH + 1),
			avatarUrl: `https://x.test/${'a'.repeat(AVATAR_URL_MAX_LENGTH)}`,
			email: '',
		});

		expect(result.success).toBe(false);
		expect(result.error?.issues.map((issue) => issue.message)).toEqual([
			'common:firstname-too-long',
			'common:lastname-too-long',
			'common:avatar-url-too-long',
		]);
	});
});
