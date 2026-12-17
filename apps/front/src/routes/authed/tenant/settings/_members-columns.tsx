import type { ReactNode } from 'react';
import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { MemberIdentity } from '~/components/members/member-identity';
import { MemberRolesChip } from '~/components/members/member-roles-chip';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import type { ColumnDef } from '~/components/table/column-type';
import { StatusPill } from '~/components/ui/product-page';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import { displayRoleName } from '~/lib/roles/display-role';
import { formatShortDate } from '~/utils/format-time';

import { InvitationIdentity, invitationStatusPill } from './_invitation-cells';

type Translate = (key: string) => string;
type InvitationTranslate = (
	key: string,
	options?: Record<string, unknown>,
) => string;

/** Renders a row's menu; absent while the user holds no member permission. */
export type RenderMemberActions = (member: StaffTenantUserRow) => ReactNode;

/** Roster columns: member, roles, full access, status, then the row menu. */
export const makeMemberColumns = (
	t: Translate,
	renderActions?: RenderMemberActions,
): ColumnDef<StaffTenantUserRow>[] => [
	{
		id: 'name',
		header: t('common:members'),
		enableSorting: false,
		// Below 768 px the roles and status columns are hidden: they go under the
		// name, so an Owner is still visible on a phone and the name keeps the width.
		cell: ({ row }) => (
			<MemberIdentity person={row.original}>
				{row.original.roleItems.length > 0 ? (
					<span
						data-testid="member-roles-inline"
						className="block text-xs break-words text-muted-foreground md:hidden"
					>
						{row.original.roleItems
							.map((role) => displayRoleName(role, t))
							.join(', ')}
					</span>
				) : null}
				<span className="mt-1 block md:hidden">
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
		meta: { width: '200px', hideBelow: 768 },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roleItems} />,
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
		meta: { width: '130px', hideBelow: 768 },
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

/** Pending invitation columns: invitee (e-mail and who sent it), roles, status
 * (the expiry), then the row actions. */
export const makeInvitationColumns = (
	t: InvitationTranslate,
	renderActions?: RenderInvitationActions,
): ColumnDef<StaffTenantInvitationRow>[] => [
	{
		id: 'email',
		header: t('common:invitation'),
		enableSorting: false,
		cell: ({ row }) => <InvitationIdentity invitation={row.original} t={t} />,
	},
	{
		id: 'roles',
		header: t('common:list-roles'),
		enableSorting: false,
		meta: { width: '200px', hideBelow: 768 },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roleNames} />,
	},
	{
		id: 'status',
		header: t('common:status'),
		enableSorting: false,
		meta: { width: '170px', hideBelow: 768 },
		cell: ({ row }) => invitationStatusPill(row.original, t),
	},
	...(renderActions
		? [
				{
					id: 'actions',
					header: () => <span className="sr-only">{t('common:actions')}</span>,
					enableSorting: false,
					// Two buttons from 768 px; below, the compact menu in a flexible cell.
					meta: { width: '200px', pinWidthAbove: 768 },
					cell: ({ row }) => renderActions(row.original),
				} satisfies ColumnDef<StaffTenantInvitationRow>,
			]
		: []),
];
