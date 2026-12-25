import { MemberRolesChip } from '~/components/members/member-roles-chip';
import { MemberStatusPill } from '~/components/members/member-status-pill';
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
		header: t('members'),
		enableSorting: false,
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
		meta: { width: '180px', hideBelow: 768 },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roleItems} />,
	},
	{
		id: 'status',
		header: t('status'),
		accessorKey: 'status',
		meta: { width: '130px' },
		cell: ({ getValue }) => (
			<MemberStatusPill status={getValue<string | null>()} t={t} />
		),
	},
	{
		id: 'actions',
		header: () => <span className="sr-only">{t('actions')}</span>,
		enableSorting: false,
		meta: { width: '40px', align: 'center' },
		cell: ({ row }) => (
			<TenantUserRowActions
				tenantId={tenantId}
				user={row.original}
				onSessionExpired={onSessionExpired}
			/>
		),
	},
];
