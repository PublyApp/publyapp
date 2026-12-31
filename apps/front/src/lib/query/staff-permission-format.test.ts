import { describe, expect, test } from 'vitest';

import {
	flattenPermissionCatalog,
	formatModuleLabel,
	getPermissionGroupKey,
} from './staff-permission-format';

describe('formatModuleLabel', () => {
	test('capitalizes every word of a single-segment key', () => {
		expect(formatModuleLabel('posts')).toBe('Posts');
	});

	test('turns underscores and hyphens into word separators', () => {
		expect(formatModuleLabel('audit_logs')).toBe('Audit Logs');
		expect(formatModuleLabel('user-roles')).toBe('User Roles');
		expect(formatModuleLabel('audit_logs-billing')).toBe('Audit Logs Billing');
	});

	test('trims surrounding whitespace', () => {
		expect(formatModuleLabel('  billing  ')).toBe('Billing');
	});

	test('returns an empty label for an empty key', () => {
		expect(formatModuleLabel('')).toBe('');
	});
});

describe('getPermissionGroupKey', () => {
	test('returns the segment before the first dot', () => {
		expect(getPermissionGroupKey('posts.read')).toBe('posts');
		expect(getPermissionGroupKey('posts.read.write')).toBe('posts');
	});

	test('returns the segment before the first colon', () => {
		expect(getPermissionGroupKey('staff:users.read')).toBe('staff');
	});

	test('returns the whole key when it has no separator', () => {
		expect(getPermissionGroupKey('posts')).toBe('posts');
	});

	test('ignores a leading separator', () => {
		expect(getPermissionGroupKey('.read')).toBe('.read');
		expect(getPermissionGroupKey(':read')).toBe(':read');
	});

	test('uses the first separator, whichever comes first', () => {
		expect(getPermissionGroupKey('a.b:c')).toBe('a');
		expect(getPermissionGroupKey('a:b.c')).toBe('a');
	});
});

describe('flattenPermissionCatalog', () => {
	test('normalizes module, key, name and description', () => {
		expect(
			flattenPermissionCatalog({
				' posts ': {
					read: {
						key: ' posts.read ',
						name: ' Read posts ',
						description: ' View posts ',
						mayGive: false,
					},
				},
			}),
		).toEqual([
			{
				moduleKey: 'posts',
				key: 'posts.read',
				name: 'Read posts',
				description: 'View posts',
				isUnavailable: true,
			},
		]);
	});

	test('uses null for a missing or blank name and description', () => {
		expect(
			flattenPermissionCatalog({
				users: {
					read: { key: 'users.read' },
					write: { key: 'users.write', name: '  ', description: '  ' },
				},
			}),
		).toEqual([
			{
				moduleKey: 'users',
				key: 'users.read',
				name: null,
				description: null,
				isUnavailable: false,
			},
			{
				moduleKey: 'users',
				key: 'users.write',
				name: null,
				description: null,
				isUnavailable: false,
			},
		]);
	});

	test('drops malformed modules and permissions', () => {
		expect(
			flattenPermissionCatalog({
				'  ': { read: { key: 'posts.read' } },
				nullModule: null,
				posts: null,
				valid: {
					missingKey: { name: 'No key' },
					blankKey: { key: '   ' },
					notAnObject: 'nope',
					read: { key: 'users.read' },
				},
			}),
		).toEqual([
			{
				moduleKey: 'valid',
				key: 'users.read',
				name: null,
				description: null,
				isUnavailable: false,
			},
		]);
	});

	test('returns no entries for a non-object catalog', () => {
		expect(flattenPermissionCatalog(undefined)).toEqual([]);
		expect(flattenPermissionCatalog(null)).toEqual([]);
		expect(flattenPermissionCatalog('nope')).toEqual([]);
	});
});
