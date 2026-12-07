import { MemberIdentity } from '~/components/members/member-identity';
import { MemberRolesChip } from '~/components/members/member-roles-chip';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import type { ColumnDef } from '~/components/table/column-type';
import { StatusPill } from '~/components/ui/product-page';
import { statusPillTone } from '~/components/ui/status-tone';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import { normalizeInvitationStatus } from '~/routes/authed/staff/invitations/list-helpers';
import { formatTenantInvitationStatusLabel } from '~/routes/authed/staff/tenants/$tenantId/_invitation-columns';
import { formatTenantUserAccessLabel } from '~/routes/authed/staff/tenants/$tenantId/_tenant-display';
import { formatShortDate } from '~/utils/format-time';

type Translate = (key: string) => string;

const NO_VALUE = <span className="text-muted-foreground">—</span>;

/** Read-only roster columns: member, roles, full access, status. */
export const makeMemberColumns = (
	t: Translate,
): ColumnDef<StaffTenantUserRow>[] => [
	{
		id: 'name',
		header: t('common:members'),
		enableSorting: false,
		cell: ({ row }) => <MemberIdentity person={row.original} />,
	},
	{
		id: 'roles',
		header: t('common:list-roles'),
		enableSorting: false,
		meta: { width: '200px', hideBelow: 768 },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roles} />,
	},
	{
		id: 'is_full_access',
		header: t('common:access'),
		enableSorting: false,
		meta: { width: '150px' },
		cell: ({ row }) => (
			<StatusPill tone="neutral">
				{formatTenantUserAccessLabel(row.original.isFullAccess, (key) =>
					t(`common:${key}`),
				)}
			</StatusPill>
		),
	},
	{
		id: 'status',
		header: t('common:status'),
		enableSorting: false,
		meta: { width: '130px' },
		cell: ({ row }) => (
			<MemberStatusPill
				status={row.original.status}
				t={(key) => t(`common:${key}`)}
			/>
		),
	},
];

/** Read-only pending invitation columns: e-mail, invited by, expiry, status. */
export const makeInvitationColumns = (
	t: Translate,
	locale: string,
): ColumnDef<StaffTenantInvitationRow>[] => [
	{
		id: 'email',
		header: t('common:invitee'),
		enableSorting: false,
		cell: ({ row }) => (
			<span
				className="block min-w-0 truncate text-[13px] font-medium text-foreground"
				title={row.original.email}
			>
				{row.original.email}
			</span>
		),
	},
	{
		id: 'invited_by',
		header: t('common:invited-by'),
		enableSorting: false,
		meta: { width: '180px', hideBelow: 768 },
		cell: ({ row }) => (
			<span className="text-[13px] text-muted-foreground">
				{row.original.invitedByName}
			</span>
		),
	},
	{
		id: 'expires_at',
		header: t('common:expires'),
		enableSorting: false,
		meta: { width: '150px', hideBelow: 768 },
		cell: ({ row }) =>
			row.original.expiresAt ? (
				<span className="text-[13px] text-muted-foreground">
					{formatShortDate(row.original.expiresAt, locale)}
				</span>
			) : (
				NO_VALUE
			),
	},
	{
		id: 'status',
		header: t('common:status'),
		enableSorting: false,
		meta: { width: '130px' },
		cell: ({ row }) => (
			<StatusPill
				tone={statusPillTone(normalizeInvitationStatus(row.original.status))}
			>
				{formatTenantInvitationStatusLabel(
					normalizeInvitationStatus(row.original.status),
					(key) => t(`common:${key}`),
				)}
			</StatusPill>
		),
	},
];
