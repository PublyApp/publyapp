import { RoleChips, RoleNameChip } from '~/components/members/role-name-chip';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

/** The roles an invitation grants: the first role and "+N", a legacy single
 * name, or a dash. */
export const InvitationRolesCell = ({
	invitation,
}: {
	invitation: StaffTenantInvitationRow;
}) => {
	const roles = invitation.roles ?? [];
	if (roles.length > 0) {
		return <RoleChips roles={roles} />;
	}

	const roleName = invitation.roleName;
	const access = roleName?.trim().length
		? roleName
		: (invitation.roleNames ?? []).join(', ');

	if (access.length === 0) {
		return <span className="text-muted-foreground">—</span>;
	}
	return <RoleNameChip name={access} />;
};
