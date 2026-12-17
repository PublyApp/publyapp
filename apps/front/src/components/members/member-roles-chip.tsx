import { useTranslation } from 'react-i18next';
import type { StaffTenantUserRole } from '~/lib/query/staff-tenant-users';
import { displayRoleName } from '~/lib/roles/display-role';

/** One outline chip per role (wrapping inside the cell), or a dash when there are none. */
export const MemberRolesChip = ({
	roles,
}: {
	/** `isDefault` is absent where the API does not send it (the invitations list). */
	roles: Array<
		Pick<StaffTenantUserRole, 'id' | 'name' | 'isFullAccess'> & {
			isDefault?: boolean;
		}
	>;
}) => {
	const { t } = useTranslation('common');

	if (roles.length === 0) {
		return <span className="text-muted-foreground">—</span>;
	}

	return (
		<span className="flex min-w-0 flex-wrap gap-1">
			{roles.map((role) => (
				<span
					key={role.id}
					className="publy-detail-chip publy-detail-chip--outline"
				>
					{displayRoleName(role, t)}
				</span>
			))}
		</span>
	);
};
