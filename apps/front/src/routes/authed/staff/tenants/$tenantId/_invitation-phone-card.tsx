import { IconMail } from '@tabler/icons-react';
import {
	formatTenantInvitationStatusLabel,
	normalizeInvitationStatus,
	tenantInvitationStatusTone,
} from '~/components/members/invitation-status';
import { RoleNameChip } from '~/components/members/role-name-chip';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import { StatusPill } from '~/components/ui/product-page';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

import {
	renderExpiry,
	renderInvitationActions,
	type InvitationColumnArgs,
} from './_invitation-columns';
import { InvitationRolesCell } from './_invitation-roles-cell';

/** A tenant invitation as a phone card: every column of the table, and the
 * revoke menu at the end of the top line. */
export const makeInvitationCard =
	(
		args: InvitationColumnArgs,
	): ((row: StaffTenantInvitationRow) => DataTablePhoneCard) =>
	(row) => {
		const { t, locale } = args;
		const status = normalizeInvitationStatus(row.status);
		return {
			title: (
				<span className="inline-flex items-center gap-2 [overflow-wrap:anywhere]">
					<IconMail aria-hidden="true" className="size-4 shrink-0" />
					{row.email}
				</span>
			),
			badges: (
				<StatusPill tone={tenantInvitationStatusTone(status)}>
					{formatTenantInvitationStatusLabel(status, t)}
				</StatusPill>
			),
			actions: renderInvitationActions(row, args),
			figures: [
				{
					label: t('role'),
					value: row.roles?.length ? (
						<div className="flex flex-wrap gap-1">
							{row.roles.map((role) => (
								<RoleNameChip key={role.id} name={role.name} />
							))}
						</div>
					) : (
						<InvitationRolesCell invitation={row} />
					),
				},
				{ label: t('expires'), value: renderExpiry(row.expiresAt, locale) },
				...(row.invitedByName
					? [{ label: t('invited-by'), value: row.invitedByName }]
					: []),
			],
		};
	};
