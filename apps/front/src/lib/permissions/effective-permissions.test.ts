import { describe, expect, test } from 'vitest';

import {
	TENANT_PERMISSION,
	toEffectivePermissions,
	type PermissionKey,
} from './effective-permissions';

const { postsPublish, socialAccountsPublish } = TENANT_PERMISSION;

// What the server sends for a full-access user besides the wildcard: ignored.
const adminWithoutWildcard = { isAdmin: true, permissions: [] };

describe('toEffectivePermissions', () => {
	test.each<{
		name: string;
		payload: Parameters<typeof toEffectivePermissions>[0];
		keys: readonly [PermissionKey, ...PermissionKey[]];
		expected: boolean;
	}>([
		{
			name: 'null payload',
			payload: null,
			keys: [postsPublish],
			expected: false,
		},
		{
			name: 'empty payload',
			payload: {},
			keys: [postsPublish],
			expected: false,
		},
		{
			name: 'null permissions',
			payload: { permissions: null },
			keys: [postsPublish],
			expected: false,
		},
		{
			name: 'exact key granted',
			payload: { permissions: [postsPublish] },
			keys: [postsPublish],
			expected: true,
		},
		{
			name: 'one of two keys is not enough',
			payload: { permissions: [postsPublish] },
			keys: [postsPublish, socialAccountsPublish],
			expected: false,
		},
		{
			name: 'both keys granted',
			payload: { permissions: [postsPublish, socialAccountsPublish] },
			keys: [postsPublish, socialAccountsPublish],
			expected: true,
		},
		{
			name: 'wildcard alone grants everything',
			payload: { permissions: ['*'] },
			keys: [postsPublish, socialAccountsPublish],
			expected: true,
		},
		{
			name: 'wildcard next to another key',
			payload: { permissions: ['*', 'x'] },
			keys: [socialAccountsPublish],
			expected: true,
		},
		{
			name: 'trimmed, blank, null and duplicate entries are normalized',
			payload: { permissions: [` ${postsPublish} `, '', null, postsPublish] },
			keys: [postsPublish],
			expected: true,
		},
		{
			name: 'a padded wildcard still grants everything',
			payload: { permissions: [' * '] },
			keys: [postsPublish],
			expected: true,
		},
		{
			name: 'isAdmin without wildcard grants nothing',
			payload: adminWithoutWildcard,
			keys: [postsPublish],
			expected: false,
		},
	])('$name', ({ payload, keys, expected }) => {
		expect(toEffectivePermissions(payload).can(...keys)).toBe(expected);
	});
});

describe('isFullAccess', () => {
	test.each([
		{
			name: 'the wildcard (an Owner)',
			payload: { permissions: ['*'] },
			expected: true,
		},
		{
			name: 'a padded wildcard',
			payload: { permissions: [' * '] },
			expected: true,
		},
		{
			name: 'listed keys only',
			payload: { permissions: [postsPublish] },
			expected: false,
		},
		{
			name: 'isAdmin without the wildcard',
			payload: adminWithoutWildcard,
			expected: false,
		},
		{ name: 'no payload', payload: null, expected: false },
	])('$name', ({ payload, expected }) => {
		expect(toEffectivePermissions(payload).isFullAccess).toBe(expected);
	});
});
