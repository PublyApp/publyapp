import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import {
	displayRoleDescription,
	displayRoleName,
} from '~/lib/roles/display-role';

import { RoleRowActions } from './_role-card';
import { tenantRoleTypeChipClassName } from './_role-type-chip';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** A tenant role as a phone card: every column of the table, the row menu at
 * the end of the top line, and the card opens the role like the name link. */
export const makeRolePhoneCard =
	({
		tenantId,
		t,
		openRole,
		onEditRequest,
		onDeleteRequest,
	}: {
		tenantId: string;
		t: Translate;
		openRole: (roleId: string) => void;
		onEditRequest: (role: StaffTenantRoleRow) => void;
		onDeleteRequest: (role: StaffTenantRoleRow) => void;
	}): ((row: StaffTenantRoleRow) => DataTablePhoneCard) =>
	(role) => {
		const name = displayRoleName(role, t);
		return {
			title: name,
			sub: displayRoleDescription(role, t) || t('no-description-provided'),
			badges: (
				<span className={tenantRoleTypeChipClassName(role.isFullAccess)}>
					{role.isFullAccess ? t('system') : t('custom')}
				</span>
			),
			open: {
				label: t('list-open-row', { name }),
				onOpen: () => openRole(role.id),
			},
			actions: (
				<RoleRowActions
					tenantId={tenantId}
					role={role}
					onEditRequest={onEditRequest}
					onDeleteRequest={onDeleteRequest}
				/>
			),
			figures: [
				{ label: t('members'), value: role.userAccountCount },
				{ label: t('permissions'), value: role.permissionsCount },
			],
		};
	};
