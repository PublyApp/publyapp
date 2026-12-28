import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import type { StaffTenantRoleMemberRow } from '~/lib/query/staff-tenant-roles';

import { MemberIdentityLink } from '../_member-identity-link';
import {
	formatMonthYear,
	tenantUserAccessChipClassName,
} from '../_tenant-details-shell';

const VISIBLE_OTHER_ROLE_CHIP_COUNT = 2;

export const makeRoleMemberColumns = (
	tenantId: string,
	t: (key: string, options?: Record<string, unknown>) => string,
	locale: string,
): ColumnDef<StaffTenantRoleMemberRow>[] => [
	{
		id: 'name',
		header: t('members'),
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

			const visibleRoles = otherRoles.slice(0, VISIBLE_OTHER_ROLE_CHIP_COUNT);
			const overflowRoles = otherRoles.slice(VISIBLE_OTHER_ROLE_CHIP_COUNT);

			return (
				<div className="flex min-w-0 items-center gap-1">
					{visibleRoles.map((role) => (
						<span
							key={role.id}
							className="publy-detail-chip publy-detail-chip--outline max-w-24 truncate"
							title={role.name}
						>
							{role.name}
						</span>
					))}
					{overflowRoles.length > 0 ? (
						<span
							className="publy-detail-chip publy-detail-chip--outline"
							title={overflowRoles.map((role) => role.name).join(', ')}
						>
							+{overflowRoles.length}
						</span>
					) : null}
				</div>
			);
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
		header: t('staff-tenant-roles:joined'),
		accessorKey: 'joinedAt',
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.date, width: 140, hideBelow: 768 },
		cell: ({ getValue }) => (
			<span className="text-xs text-muted-foreground">
				{formatMonthYear(getValue<Date | null>(), locale)}
			</span>
		),
	},
];
