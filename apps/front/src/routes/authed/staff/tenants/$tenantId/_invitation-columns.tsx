import { IconMail } from '@tabler/icons-react';
import {
	formatTenantInvitationStatusLabel,
	normalizeInvitationStatus,
	tenantInvitationStatusTone,
} from '~/components/members/invitation-status';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTableRowActions } from '~/components/table/row-actions';
import { paletteIndex } from '~/components/ui/avatar-initials';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { StatusPill } from '~/components/ui/product-page';
import {
	isStaffTenantInvitationRevocable,
	type StaffTenantInvitationRow,
} from '~/lib/query/staff-tenant-invitations';

import { formatDateTime } from './_tenant-details-shell';

/**
 * Column definitions and label/expiry helpers for the staff tenant
 * invitations table (extracted from `invitations.tsx` to keep that route a
 * single-component file — see the `no-multi-component-file` React Doctor
 * rule).
 */

const VISIBLE_ROLE_CHIP_COUNT = 1;
const EXPIRES_SOON_MS = 48 * 60 * 60 * 1000;

export type InvitationColumnArgs = {
	locale: string;
	t: (key: string, options?: Record<string, unknown>) => string;
	isRevokePending: boolean;
	onRevoke: (row: StaffTenantInvitationRow) => void;
};

/** Honest "amber emphasis" for a near expiry — computed from the real
 * `expiresAt` value, never a fabricated "Expiring" status. */
export const isInvitationExpiringSoon = (
	expiresAt: Date | null,
	now: Date,
): boolean => {
	if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.valueOf())) {
		return false;
	}

	const diffMs = expiresAt.getTime() - now.getTime();
	return diffMs > 0 && diffMs < EXPIRES_SOON_MS;
};

export const createTenantInvitationColumns = ({
	locale,
	t,
	isRevokePending,
	onRevoke,
}: InvitationColumnArgs): ColumnDef<StaffTenantInvitationRow>[] => [
	{
		id: 'email',
		header: t('invitee'),
		accessorKey: 'email',
		meta: { icon: COLUMN_ICONS.email, width: 'fluid' },
		cell: ({ row }) => {
			const email = row.original.email;
			return (
				<div className="flex min-w-0 items-center gap-2.5">
					<span
						aria-hidden="true"
						className="publy-avatar-initials inline-flex size-[26px] shrink-0 items-center justify-center rounded-[var(--publy-radius-small-control)]"
						data-palette={paletteIndex(email)}
					>
						<IconMail className="size-3.5" />
					</span>
					<span className="min-w-0 truncate text-[13px]" title={email}>
						{email}
					</span>
				</div>
			);
		},
	},
	{
		id: 'role_name',
		header: t('role'),
		accessorKey: 'roleName',
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.role, width: 200, hideBelow: 768 },
		cell: ({ row }) => {
			const roles = row.original.roles ?? [];
			if (roles.length > 0) {
				const visibleRoles = roles.slice(0, VISIBLE_ROLE_CHIP_COUNT);
				const overflowRoles = roles.slice(VISIBLE_ROLE_CHIP_COUNT);

				return (
					<div className="flex min-w-0 items-center gap-1">
						{visibleRoles.map((role) => (
							<span
								key={role.id}
								className="publy-detail-chip publy-detail-chip--outline max-w-full truncate"
								title={role.name}
							>
								{role.name}
							</span>
						))}
						{overflowRoles.length > 0 ? (
							<span
								className="publy-detail-chip publy-detail-chip--outline shrink-0"
								title={overflowRoles.map((role) => role.name).join(', ')}
							>
								+{overflowRoles.length}
							</span>
						) : null}
					</div>
				);
			}

			const roleName = row.original.roleName;
			const access = roleName?.trim().length
				? roleName
				: (row.original.roleNames ?? []).join(', ');

			if (access.length === 0) {
				return <span className="text-muted-foreground">—</span>;
			}

			return (
				<span className="publy-detail-chip publy-detail-chip--outline">
					{access}
				</span>
			);
		},
	},
	{
		id: 'invited_by',
		header: t('invited-by'),
		accessorKey: 'invitedByName',
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.invitedBy, width: 150, hideBelow: 1024 },
		cell: ({ getValue }) => (
			<span className="text-[13px] text-muted-foreground">
				{getValue<string>()}
			</span>
		),
	},
	{
		id: 'expires_at',
		header: t('expires'),
		accessorFn: (row) => row.expiresAt,
		meta: {
			icon: COLUMN_ICONS.expiry,
			width: 176,
			hideBelow: 768,
			cellClassName: 'whitespace-nowrap',
		},
		cell: ({ row }) => {
			const expiresAt = row.original.expiresAt;
			const isExpiringSoon = isInvitationExpiringSoon(expiresAt, new Date());
			return (
				<span
					className={
						isExpiringSoon
							? 'text-[13px] font-medium text-[var(--publy-warning)]'
							: 'text-[13px] text-muted-foreground'
					}
				>
					{formatDateTime(expiresAt, locale)}
				</span>
			);
		},
	},
	{
		id: 'status',
		header: t('status'),
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.status, width: 128 },
		cell: ({ row }) => {
			const status = normalizeInvitationStatus(row.original.status);
			return (
				<StatusPill tone={tenantInvitationStatusTone(status)}>
					{formatTenantInvitationStatusLabel(status, t)}
				</StatusPill>
			);
		},
	},
	{
		id: 'actions',
		header: () => <span className="sr-only">{t('actions')}</span>,
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.actions, width: 40, align: 'center' },
		cell: ({ row }) =>
			isStaffTenantInvitationRevocable(row.original) ? (
				<DataTableRowActions
					ariaLabel={t('actions-for', {
						name: row.original.email || t('invitation'),
					})}
					testId={`staff-tenant-invitation-actions-${row.original.id}`}
				>
					<DropdownMenuItem
						variant="destructive"
						disabled={isRevokePending}
						onClick={() => onRevoke(row.original)}
					>
						{t('revoke')}
					</DropdownMenuItem>
				</DataTableRowActions>
			) : (
				<span className="flex justify-center text-muted-foreground">
					<span aria-hidden="true">—</span>
					<span className="sr-only">{t('no-actions-available')}</span>
				</span>
			),
	},
];
