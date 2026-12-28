import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import { RoleNameChip } from '~/components/members/role-name-chip';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-cards';
import type { StaffTenantRoleMemberRow } from '~/lib/query/staff-tenant-roles';

import {
	formatMonthYear,
	tenantUserAccessChipClassName,
} from '../_tenant-details-shell';

/** The members of a role as phone cards: the table's columns, and the card
 * opens the member's page like the name link does. */
export const makeRoleMemberCard =
	(
		t: (key: string, options?: Record<string, unknown>) => string,
		locale: string,
		openMember: (userId: string) => void,
	): ((row: StaffTenantRoleMemberRow) => DataTablePhoneCard) =>
	(row) => ({
		title: row.displayName,
		sub: row.email,
		badges: <MemberStatusPill status={row.status} t={t} />,
		open: {
			label: row.displayName,
			onOpen: () => openMember(row.userId),
		},
		figures: [
			[
				t('access'),
				<span className={tenantUserAccessChipClassName(row.isFullAccess)}>
					{formatTenantUserAccessLabel(row.isFullAccess, t)}
				</span>,
			],
			[t('member-since'), formatMonthYear(row.joinedAt, locale)],
			[
				t('staff-tenant-roles:other-roles'),
				row.otherRoles.length === 0 ? (
					<span className="text-xs text-muted-foreground">
						{t('staff-tenant-roles:no-other-roles')}
					</span>
				) : (
					row.otherRoles.map((role) => (
						<RoleNameChip key={role.id} name={role.name} />
					))
				),
			],
		],
	});
