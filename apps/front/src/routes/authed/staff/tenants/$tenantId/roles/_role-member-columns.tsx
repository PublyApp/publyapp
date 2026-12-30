import type { ReactNode } from 'react';
import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import { RoleChips } from '~/components/members/role-name-chip';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import type { StaffTenantRoleMemberRow } from '~/lib/query/staff-tenant-roles';

import { MemberIdentityLink } from '../_member-identity-link';
import {
	formatMonthYear,
	tenantUserAccessChipClassName,
} from '../_tenant-details-shell';

export const makeRoleMemberColumns = (
	tenantId: string,
	t: (key: string, options?: Record<string, unknown>) => string,
	locale: string,
	renderActions?: (member: StaffTenantRoleMemberRow) => ReactNode,
): ColumnDef<StaffTenantRoleMemberRow>[] => [
	{
		id: 'name',
		header: t('list-column-member'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.person, width: 'fluid' },
		cell: ({ row }) => (
			<MemberIdentityLink
				person={row.original}
				tenantId={tenantId}
				userId={row.original.userId}
			/>
		),
	},
	{
		id: 'is_full_access',
		header: t('access'),
		accessorKey: 'isFullAccess',
		meta: { icon: COLUMN_ICONS.access, width: 150, hideBelow: 768 },
		cell: ({ getValue }) => {
			const isFullAccess = getValue<boolean>();
			return (
				<span className={tenantUserAccessChipClassName(isFullAccess)}>
					{formatTenantUserAccessLabel(isFullAccess, t)}
				</span>
			);
		},
	},
	{
		id: 'otherRoles',
		header: t('staff-tenant-roles:other-roles'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.role, width: 250, hideBelow: 1024 },
		cell: ({ row }) => {
			const otherRoles = row.original.otherRoles;
			if (otherRoles.length === 0) {
				return (
					<span className="text-xs text-muted-foreground">
						{t('staff-tenant-roles:no-other-roles')}
					</span>
				);
			}

			return <RoleChips roles={otherRoles} />;
		},
	},
	{
		id: 'status',
		header: t('status'),
		accessorKey: 'status',
		meta: { icon: COLUMN_ICONS.status, width: 130 },
		cell: ({ getValue }) => (
			<MemberStatusPill status={getValue<string | null>()} t={t} />
		),
	},
	{
		id: 'joinedAt',
		header: t('member-since'),
		accessorKey: 'joinedAt',
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.date, width: 140, hideBelow: 768 },
		cell: ({ getValue }) => (
			<span className="text-xs text-muted-foreground">
				{formatMonthYear(getValue<Date | null>(), locale)}
			</span>
		),
	},
	...(renderActions
		? [
				{
					id: 'actions',
					header: () => <span className="sr-only">{t('actions')}</span>,
					enableSorting: false,
					meta: { icon: COLUMN_ICONS.actions, width: 40, align: 'center' },
					cell: ({ row }) => renderActions(row.original),
				} satisfies ColumnDef<StaffTenantRoleMemberRow>,
			]
		: []),
];
