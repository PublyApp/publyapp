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
import { displayRoleName } from '~/lib/roles/display-role';
import { formatShortDate } from '~/utils/format-time';

import { MEMBERS_FOLD_BELOW } from './_members-fold';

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
		// Below 1024 px the roles and status columns are hidden: they go under the
		// name, so an Owner is still visible on a phone and the name keeps the width.
		cell: ({ row }) => (
			<MemberIdentity person={row.original}>
				{row.original.roleItems.length > 0 ? (
					<span
						data-testid="member-roles-inline"
						className="block text-xs break-words text-muted-foreground lg:hidden"
					>
						{row.original.roleItems
							.map((role) => displayRoleName(role, t))
							.join(', ')}
					</span>
				) : null}
				<span className="mt-1 block lg:hidden">
					<MemberStatusPill
						status={row.original.status}
						t={(key) => t(`common:${key}`)}
					/>
				</span>
			</MemberIdentity>
		),
	},
	{
		id: 'roles',
		header: t('common:list-roles'),
		enableSorting: false,
		meta: { width: '200px', hideBelow: MEMBERS_FOLD_BELOW },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roleItems} />,
	},
	{
		id: 'is_full_access',
		header: t('common:access'),
		enableSorting: false,
		meta: { width: '150px', hideBelow: MEMBERS_FOLD_BELOW },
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
		meta: { width: '130px', hideBelow: MEMBERS_FOLD_BELOW },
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
		meta: { width: '180px', hideBelow: MEMBERS_FOLD_BELOW },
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
		meta: { width: '150px', hideBelow: MEMBERS_FOLD_BELOW },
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
