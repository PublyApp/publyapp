import type { ReactNode } from 'react';
import {
	formatTenantInvitationStatusLabel,
	normalizeInvitationStatus,
} from '~/components/members/invitation-status';
import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { MemberIdentity } from '~/components/members/member-identity';
import { MemberRolesChip } from '~/components/members/member-roles-chip';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import type { ColumnDef } from '~/components/table/column-type';
import { StatusPill } from '~/components/ui/product-page';
import { statusPillTone } from '~/components/ui/status-tone';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import { formatShortDate } from '~/utils/format-time';

type Translate = (key: string) => string;

/** Renders a row's menu; absent while the user holds no member permission. */
export type RenderMemberActions = (member: StaffTenantUserRow) => ReactNode;

const NO_VALUE = <span className="text-muted-foreground">—</span>;

/** Roster columns: member, roles, full access, status, then the row menu. */
export const makeMemberColumns = (
	t: Translate,
	renderActions?: RenderMemberActions,
): ColumnDef<StaffTenantUserRow>[] => [
	{
		id: 'name',
		header: t('common:members'),
		enableSorting: false,
		// Below 768 px the roles column is hidden: they go under the name, so an
		// Owner is still visible on a phone.
		cell: ({ row }) => (
			<MemberIdentity person={row.original}>
				{row.original.roles.length > 0 ? (
					<span
						data-testid="member-roles-inline"
						className="block text-xs break-words text-muted-foreground md:hidden"
					>
						{row.original.roles.join(', ')}
					</span>
				) : null}
			</MemberIdentity>
		),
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
		meta: { width: '150px', hideBelow: 768 },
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
	...(renderActions
		? [
				{
					id: 'actions',
					header: () => <span className="sr-only">{t('common:actions')}</span>,
					enableSorting: false,
					meta: { width: '40px', align: 'center' },
					cell: ({ row }) => renderActions(row.original),
				} satisfies ColumnDef<StaffTenantUserRow>,
			]
		: []),
];

/** Renders an invitation's menu; absent while the user holds no invitation permission. */
export type RenderInvitationActions = (
	invitation: StaffTenantInvitationRow,
) => ReactNode;

/** Pending invitation columns: e-mail, roles, invited by, expiry, status, then the row menu. */
export const makeInvitationColumns = (
	t: Translate,
	locale: string,
	renderActions?: RenderInvitationActions,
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
		id: 'roles',
		header: t('common:list-roles'),
		enableSorting: false,
		meta: { width: '200px', hideBelow: 768 },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roleNames} />,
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
	...(renderActions
		? [
				{
					id: 'actions',
					header: () => <span className="sr-only">{t('common:actions')}</span>,
					enableSorting: false,
					// Two buttons from 768 px; below, the compact menu in a flexible cell.
					meta: { width: '220px', pinWidthAbove: 768 },
					cell: ({ row }) => renderActions(row.original),
				} satisfies ColumnDef<StaffTenantInvitationRow>,
			]
		: []),
];
