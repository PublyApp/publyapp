import { describe, expect, test } from 'vitest';

import type { TenantRoleForTenantItem } from '@org/client-ts/models/index';

import { toTenantRoleRows } from './tenant-roles';

const item = (id: string, mayGive?: boolean) =>
	({
		id,
		name: `Role ${id}`,
		isDefault: false,
		isFullAccess: false,
		mayGive,
	}) as TenantRoleForTenantItem;

describe('toTenantRoleRows', () => {
	test('carries the API verdict on whether the member may give each role', () => {
		const rows = toTenantRoleRows([item('a', true), item('b', false)]);

		expect(rows.map((row) => [row.id, row.mayGive])).toEqual([
			['a', true],
			['b', false],
		]);
	});

	test('a role without a verdict is not offered', () => {
		expect(toTenantRoleRows([item('a')])[0]?.mayGive).toBe(false);
	});
});
