import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import { StatusPill } from '~/components/ui/product-page';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import {
	displayRoleDescription,
	displayRoleName,
} from '~/lib/roles/display-role';

/** A role as a phone card; it opens the role like the name link. */
export const makeRolePhoneCard =
	({
		t,
		selectedRoleId,
		onOpen,
	}: {
		t: (key: string, options?: Record<string, unknown>) => string;
		selectedRoleId: string | undefined;
		onOpen: (roleId: string) => void;
	}): ((row: StaffTenantRoleRow) => DataTablePhoneCard) =>
	(role) => ({
		title: displayRoleName(role, t),
		sub: displayRoleDescription(role, t) || t('common:no-description-provided'),
		badges: (
			<StatusPill tone={role.isFullAccess ? 'warning' : 'neutral'}>
				{role.isFullAccess ? t('common:full-access') : t('common:custom')}
			</StatusPill>
		),
		current: role.id === selectedRoleId,
		open: {
			label: t('common:list-open-row', { name: displayRoleName(role, t) }),
			onOpen: () => onOpen(role.id),
		},
		figures: [
			{ label: t('common:members'), value: role.userAccountCount },
			{ label: t('common:permissions'), value: role.permissionsCount },
		],
	});
