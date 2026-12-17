import { describe, expect, test } from 'vitest';

import { buildPermissionGroupColumns } from './permission-group-columns';

describe('buildPermissionGroupColumns', () => {
	test('assigns all 13 canonical modules to the design column flows', () => {
		const moduleKeys = [
			'posts',
			'media',
			'calendar',
			'channels',
			'approvals',
			'analytics',
			'members',
			'invitations',
			'roles',
			'settings',
			'billing',
			'audit_logs',
			'modules',
		];
		const groups = moduleKeys.map((moduleKey) => ({
			moduleKey,
			moduleLabel: moduleKey,
			options: [],
		}));

		const [leftGroups, rightGroups] = buildPermissionGroupColumns(groups);

		expect(leftGroups.map((group) => group.moduleKey)).toEqual([
			'posts',
			'media',
			'calendar',
			'invitations',
			'audit_logs',
			'modules',
		]);
		expect(rightGroups.map((group) => group.moduleKey)).toEqual([
			'channels',
			'approvals',
			'analytics',
			'members',
			'settings',
			'billing',
			'roles',
		]);
	});

	test('appends future modules in catalog order to the shorter column', () => {
		const groups = ['posts', 'channels', 'future_a', 'future_b'].map(
			(moduleKey) => ({
				moduleKey,
				moduleLabel: moduleKey,
				options: [],
			}),
		);

		const [leftGroups, rightGroups] = buildPermissionGroupColumns(groups);

		expect(leftGroups.map((group) => group.moduleKey)).toEqual([
			'posts',
			'future_a',
		]);
		expect(rightGroups.map((group) => group.moduleKey)).toEqual([
			'channels',
			'future_b',
		]);
	});
});
