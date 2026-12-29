import { Link } from '@tanstack/react-router';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import { StatusPill } from '~/components/ui/product-page';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import {
	displayRoleDescription,
	displayRoleName,
} from '~/lib/roles/display-role';

type Translate = (key: string) => string;

/** The role's name opens its read-only permission matrix (`?role=<id>`). */
const RoleNameCell = ({
	role,
	selected,
	t,
}: {
	role: StaffTenantRoleRow;
	selected: boolean;
	t: Translate;
}) => (
	<Link
		to="/tenant/settings/roles"
		search={{ role: role.id }}
		resetScroll={false}
		className="publy-record-link truncate text-[13px] font-medium"
		aria-current={selected ? 'true' : undefined}
		data-testid={`tenant-role-link-${role.id}`}
	>
		{displayRoleName(role, t)}
	</Link>
);

const CountCell = ({ value }: { value: number }) => (
	<span className="text-[13px] tabular-nums text-foreground">{value}</span>
);

/** Read-only role list: name, description, members, permissions, access. */
export const makeRoleColumns = (
	t: Translate,
	selectedRoleId: string | undefined,
): ColumnDef<StaffTenantRoleRow>[] => [
	{
		id: 'name',
		header: t('common:role'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.role, width: 'fluid' },
		cell: ({ row }) => (
			<RoleNameCell
				role={row.original}
				selected={row.original.id === selectedRoleId}
				t={t}
			/>
		),
	},
	{
		id: 'description',
		header: t('common:description'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.description, width: 'fluid', hideBelow: 768 },
		cell: ({ row }) => (
			<span className="block truncate text-xs text-muted-foreground">
				{displayRoleDescription(row.original, t) ||
					t('common:no-description-provided')}
			</span>
		),
	},
	{
		id: 'members',
		header: t('common:members'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.count, width: 110 },
		cell: ({ row }) => <CountCell value={row.original.userAccountCount} />,
	},
	{
		id: 'permissions',
		header: t('common:permissions'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.permissions, width: 132 },
		cell: ({ row }) => <CountCell value={row.original.permissionsCount} />,
	},
	{
		id: 'is_full_access',
		header: t('common:access'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.access, width: 150 },
		cell: ({ row }) => (
			<StatusPill tone={row.original.isFullAccess ? 'warning' : 'neutral'}>
				{row.original.isFullAccess
					? t('common:full-access')
					: t('common:custom')}
			</StatusPill>
		),
	},
];
