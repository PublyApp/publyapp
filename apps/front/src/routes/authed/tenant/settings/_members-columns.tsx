import type { ColumnDef } from '~/components/table/column-type';
import { PersonAvatar } from '~/components/ui/person-avatar';
import { StatusPill } from '~/components/ui/product-page';
import { statusPillTone } from '~/components/ui/status-tone';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import { normalizeInvitationStatus } from '~/routes/authed/staff/invitations/list-helpers';
import {
	formatTenantUserAccessLabel,
	formatTenantUserStatusLabel,
} from '~/routes/authed/staff/tenants/$tenantId/_tenant-display';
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
		cell: ({ row }) => (
			<div className="flex min-w-0 items-center gap-2.5">
				<PersonAvatar
					name={row.original.displayName}
					avatarUrl={row.original.avatarUrl}
				/>
				<span className="min-w-0 space-y-0.5">
					<span
						className="block truncate text-[13px] font-medium text-foreground"
						title={row.original.displayName}
					>
						{row.original.displayName}
					</span>
					<span
						className="block truncate text-xs text-muted-foreground"
						title={row.original.email}
					>
						{row.original.email}
					</span>
				</span>
			</div>
		),
	},
	{
		id: 'roles',
		header: t('common:list-roles'),
		enableSorting: false,
		meta: { width: '200px', hideBelow: 768 },
		cell: ({ row }) =>
			row.original.roles.length > 0 ? (
				<span className="publy-detail-chip publy-detail-chip--outline">
					{row.original.roles.join(', ')}
				</span>
			) : (
				NO_VALUE
			),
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
			<StatusPill tone={statusPillTone(row.original.status)}>
				{formatTenantUserStatusLabel(row.original.status, (key) =>
					t(`common:${key}`),
				)}
			</StatusPill>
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
		cell: ({ row }) => {
			// The API sends the enum name (`Pending`); translate a known,
			// lowercased status only, never the raw value.
			const status = normalizeInvitationStatus(row.original.status);

			return (
				<StatusPill tone={statusPillTone(status)}>
					{status === 'unknown'
						? t('common:status-unknown')
						: t(`common:invitation-status-${status}`)}
				</StatusPill>
			);
		},
	},
];
