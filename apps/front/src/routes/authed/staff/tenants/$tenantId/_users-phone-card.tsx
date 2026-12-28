import { MemberRolesChip } from '~/components/members/member-roles-chip';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { TenantUserRowActions } from './_users-row-actions';

/** A tenant member as a phone card: the table's columns, the row menu at the
 * end of the top line, and the card opens the member like the name link. */
export const makeTenantUserCard =
	({
		tenantId,
		t,
		openUser,
		onSessionExpired,
	}: {
		tenantId: string;
		t: (key: string, options?: Record<string, unknown>) => string;
		openUser: (userId: string) => void;
		onSessionExpired: () => void;
	}): ((row: StaffTenantUserRow) => DataTablePhoneCard) =>
	(row) => ({
		title: row.displayName,
		sub: row.email,
		badges: <MemberStatusPill status={row.status} t={t} />,
		open: {
			label: t('list-open-row', { name: row.displayName }),
			onOpen: () => openUser(row.id),
		},
		actions: (
			<TenantUserRowActions
				tenantId={tenantId}
				user={row}
				onSessionExpired={onSessionExpired}
			/>
		),
		figures: [
			{
				label: t('list-roles'),
				value: <MemberRolesChip roles={row.roleItems} />,
			},
		],
	});
