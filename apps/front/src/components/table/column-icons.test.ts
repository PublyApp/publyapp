import { describe, expect, test } from 'vitest';
import { createTenantInvitationColumns } from '~/routes/authed/staff/tenants/$tenantId/_invitation-columns';
import { makeTenantActivityColumns } from '~/routes/authed/staff/tenants/$tenantId/_tenant-activity-columns';
import { makeTenantUserColumns } from '~/routes/authed/staff/tenants/$tenantId/_users-columns';
import { makeAssignMembersColumns } from '~/routes/authed/staff/tenants/$tenantId/roles/$roleId/_assign-members-columns';
import { makeTenantRoleColumns } from '~/routes/authed/staff/tenants/$tenantId/roles/_role-columns';
import { makeRoleMemberColumns } from '~/routes/authed/staff/tenants/$tenantId/roles/_role-member-columns';
import {
	makeInvitationColumns,
	makeMemberColumns,
} from '~/routes/authed/tenant/settings/_members-columns';
import { makeRoleColumns } from '~/routes/authed/tenant/settings/_roles-columns';

import { columnDisplayMeta } from './column-display-meta';
import { COLUMN_ICONS } from './column-icons';

const t = (key: string) => key;
const noop = () => null;

describe('column header icons', () => {
	test('every column of the shared-meta tables has an icon and a number width', () => {
		const columns = [
			...makeTenantUserColumns('t1', t, () => {}),
			...makeTenantActivityColumns(t, 'en'),
			...makeRoleMemberColumns('t1', t, 'en'),
			...makeMemberColumns(t, noop),
			...makeInvitationColumns(t, noop),
			...makeRoleColumns(t, undefined),
			...makeTenantRoleColumns('t1', t, noop, noop),
			...makeAssignMembersColumns(
				't1',
				t,
				new Set(),
				new Set(),
				new Set(),
				noop,
			),
			...createTenantInvitationColumns({
				locale: 'en',
				t,
				isRevokePending: false,
				onRevoke: noop,
			}),
		];

		for (const column of columns) {
			const meta = columnDisplayMeta(column);
			expect(meta.icon, `icon of ${column.id}`).toBeDefined();
			expect(['number', 'undefined']).toContain(typeof meta.width);
		}
	});

	test('the same kind of column has the same icon on the members and invitations tables', () => {
		const icons = (columns: ReturnType<typeof makeMemberColumns>) =>
			Object.fromEntries(
				columns.map((column) => [column.id, columnDisplayMeta(column).icon]),
			);
		const members = icons(makeMemberColumns(t, noop));
		const invitations = icons(makeInvitationColumns(t, noop));

		expect(members.status).toBe(COLUMN_ICONS.status);
		expect(invitations.status).toBe(members.status);
		expect(invitations.roles).toBe(members.roles);
	});
});
