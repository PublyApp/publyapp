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

import { InvitationIdentity, InvitationStatusPill } from './_invitation-cells';
import { MEMBERS_FOLD_BELOW } from './_members-fold';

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
		meta: { width: '200px', hideBelow: MEMBERS_FOLD_BELOW },
		cell: ({ row }) => <MemberRolesChip roles={row.original.roles} />,
	},
	{
		id: 'status',
		header: t('common:status'),
		enableSorting: false,
		meta: { width: '170px', hideBelow: MEMBERS_FOLD_BELOW },
		cell: ({ row }) => <InvitationStatusPill invitation={row.original} t={t} />,
	},
	...(renderActions
		? [
				{
					id: 'actions',
					header: () => <span className="sr-only">{t('common:actions')}</span>,
					enableSorting: false,
					// Two buttons from 1024 px; below, the compact menu in a 48 px cell.
					meta: {
						width: '200px',
						pinWidthAbove: MEMBERS_FOLD_BELOW,
						widthBelowPin: '48px',
					},
					cell: ({ row }) => renderActions(row.original),
				} satisfies ColumnDef<StaffTenantInvitationRow>,
			]
		: []),
];
