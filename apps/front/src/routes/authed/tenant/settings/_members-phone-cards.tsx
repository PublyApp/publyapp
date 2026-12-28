import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { MemberRolesChip } from '~/components/members/member-roles-chip';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import { StatusPill } from '~/components/ui/product-page';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { InvitationStatusPill } from './_invitation-cells';
import { invitationSentLine, type Translate } from './_invitation-expiry';
import type {
	RenderInvitationActions,
	RenderMemberActions,
} from './_members-columns';

/** A team member as a phone card: the table's columns, and the row menu (when
 * the user may act) at the end of the top line. */
export const makeMemberCard =
	(
		t: Translate,
		renderActions?: RenderMemberActions,
	): ((row: StaffTenantUserRow) => DataTablePhoneCard) =>
	(member) => ({
		title: member.displayName,
		sub: member.email,
		badges: (
			<MemberStatusPill
				status={member.status}
				t={(key) => t(`common:${key}`)}
			/>
		),
		actions: renderActions?.(member),
		figures: [
			{
				label: t('common:list-roles'),
				value: <MemberRolesChip roles={member.roleItems} />,
			},
			{
				label: t('common:access'),
				value: (
					<StatusPill tone="neutral">
						{formatTenantUserAccessLabel(member.isFullAccess, (key) =>
							t(`common:${key}`),
						)}
					</StatusPill>
				),
			},
		],
	});

/** A pending invitation as a phone card: the table's columns, and the row
 * menu (when the user may act) at the end of the top line. */
export const makeInvitationCard =
	(
		t: Translate,
		renderActions?: RenderInvitationActions,
	): ((row: StaffTenantInvitationRow) => DataTablePhoneCard) =>
	(invitation) => ({
		title: invitation.email,
		sub: invitationSentLine(invitation, t),
		badges: <InvitationStatusPill invitation={invitation} t={t} />,
		actions: renderActions?.(invitation),
		figures: [
			{
				label: t('common:list-roles'),
				value: <MemberRolesChip roles={invitation.roles} />,
			},
		],
	});
