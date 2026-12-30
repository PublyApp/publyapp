import type { ReactNode } from 'react';
import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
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
		renderActions?: (member: StaffTenantRoleMemberRow) => ReactNode,
	): ((row: StaffTenantRoleMemberRow) => DataTablePhoneCard) =>
	(row) => ({
		title: row.displayName,
		sub: row.email,
		badges: <MemberStatusPill status={row.status} t={t} />,
		actions: renderActions?.(row),
		open: {
			label: t('list-open-row', { name: row.displayName }),
			onOpen: () => openMember(row.userId),
		},
		figures: [
			{
				label: t('access'),
				value: (
					<span className={tenantUserAccessChipClassName(row.isFullAccess)}>
						{formatTenantUserAccessLabel(row.isFullAccess, t)}
					</span>
				),
			},
			{
				label: t('member-since'),
				value: formatMonthYear(row.joinedAt, locale),
			},
		],
		extra: (
			<div className="min-w-0">
				<p className="text-xs text-muted-foreground">
					{t('staff-tenant-roles:other-roles')}
				</p>
				<p className="text-sm break-words">
					{row.otherRoles.length === 0
						? t('staff-tenant-roles:no-other-roles')
						: row.otherRoles.map((role) => role.name).join(', ')}
				</p>
			</div>
		),
	});
