import { MemberRolesChip } from '~/components/members/member-roles-chip';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { MemberIdentityLink } from './_member-identity-link';
import { TenantUserRowActions } from './_users-row-actions';

export const makeTenantUserColumns = (
	tenantId: string,
	t: (key: string) => string,
	onSessionExpired: () => void,
): ColumnDef<StaffTenantUserRow>[] => [
	{
		id: 'name',
		header: t('list-column-member'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.person, width: 'fluid' },
		cell: ({ row }) => (
			<MemberIdentityLink
				person={row.original}
				tenantId={tenantId}
				userId={row.original.id}
			/>
		),
	},
	{
		id: 'is_full_access',
		header: t('list-roles'),
		accessorKey: 'isFullAccess',
		meta: { icon: COLUMN_ICONS.role, width: 180, hideBelow: 1024 },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roleItems} />,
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
		id: 'actions',
		header: () => <span className="sr-only">{t('actions')}</span>,
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.actions, width: 40, align: 'center' },
		cell: ({ row }) => (
			<TenantUserRowActions
				tenantId={tenantId}
				user={row.original}
				onSessionExpired={onSessionExpired}
			/>
		),
	},
];
