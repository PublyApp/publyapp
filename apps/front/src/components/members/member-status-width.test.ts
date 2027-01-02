import { describe, expect, test } from 'vitest';
import { makeTenantUserColumns } from '~/routes/authed/staff/tenants/$tenantId/_users-columns';
import { makeRoleMemberColumns } from '~/routes/authed/staff/tenants/$tenantId/roles/_role-member-columns';
import { makeMemberColumns } from '~/routes/authed/tenant/settings/_members-columns';

const t = (key: string) => key;

/** "Suspendu globalement" is 149.5 px wide and the cell keeps 29 px around a pill: 180 px. */
const MEMBER_STATUS_COLUMN_WIDTH = 180;

const statusWidth = (columns: { id?: string; meta?: { width?: unknown } }[]) =>
	columns.find((column) => column.id === 'status')?.meta?.width;

describe('the status column of every members table fits "Suspendu globalement"', () => {
	test('organisation members (staff)', () => {
		expect(
			statusWidth(makeTenantUserColumns('tenant-1', t, () => undefined)),
		).toBe(MEMBER_STATUS_COLUMN_WIDTH);
	});

	test('role members (staff)', () => {
		expect(statusWidth(makeRoleMemberColumns('tenant-1', t, 'fr'))).toBe(
			MEMBER_STATUS_COLUMN_WIDTH,
		);
	});

	test('organisation settings members', () => {
		expect(statusWidth(makeMemberColumns(t, () => null))).toBe(
			MEMBER_STATUS_COLUMN_WIDTH,
		);
	});

	test('the settings access column keeps the 170 px its longest label needs', () => {
		const access = makeMemberColumns(t, () => null).find(
			(column) => column.id === 'is_full_access',
		);
		expect(access?.meta?.width).toBe(170);
	});
});
