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
import { type StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

import { InvitationRolesCell } from './_invitation-roles-cell';
import { formatDateTime } from './_tenant-details-shell';

/**
 * Column definitions and label/expiry helpers for the staff tenant
 * invitations table (extracted from `invitations.tsx` to keep that route a
 * single-component file — see the `no-multi-component-file` React Doctor
 * rule).
 */

const EXPIRES_SOON_MS = 48 * 60 * 60 * 1000;

export type InvitationColumnArgs = {
	locale: string;
	t: (key: string, options?: Record<string, unknown>) => string;
	isRevokePending: boolean;
	onRevoke: (row: StaffTenantInvitationRow) => void;
	/** Route permission and the API's answer, asked together by the page. */
	mayRevoke: (row: StaffTenantInvitationRow) => boolean;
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

export const renderExpiry = (expiresAt: Date | null, locale: string) => {
	const expiringSoon = isInvitationExpiringSoon(expiresAt, new Date());
	return (
		<span
			className={
				expiringSoon
					? 'text-[13px] font-medium text-[var(--publy-warning)]'
					: 'text-[13px] text-muted-foreground'
			}
		>
			{formatDateTime(expiresAt, locale)}
		</span>
	);
};

/** The row's menu (revoke), or a dash for an invitation that cannot be revoked. */
export const renderInvitationActions = (
	invitation: StaffTenantInvitationRow,
	{
		t,
		isRevokePending,
		onRevoke,
		mayRevoke,
	}: Pick<
		InvitationColumnArgs,
		't' | 'isRevokePending' | 'onRevoke' | 'mayRevoke'
	>,
) =>
	mayRevoke(invitation) ? (
		<DataTableRowActions
			ariaLabel={t('actions-for', {
				name: invitation.email || t('invitation'),
			})}
			testId={`staff-tenant-invitation-actions-${invitation.id}`}
		>
			<DropdownMenuItem
				variant="destructive"
				disabled={isRevokePending}
				onClick={() => onRevoke(invitation)}
			>
				{t('revoke')}
			</DropdownMenuItem>
		</DataTableRowActions>
	) : (
		<span className="flex justify-center text-muted-foreground">
			<span aria-hidden="true">—</span>
			<span className="sr-only">{t('no-actions-available')}</span>
		</span>
	);

export const createTenantInvitationColumns = ({
	locale,
	t,
	isRevokePending,
	onRevoke,
	mayRevoke,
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
					<div className="min-w-0">
						<span className="block truncate text-[13px]" title={email}>
							{email}
						</span>
						{/* The role, invited-by and expiry columns fold under the address when hidden. */}
						<span className="hidden pt-0.5 [[data-hidden-columns~=role\_name]_&]:block">
							<InvitationRolesCell invitation={row.original} />
						</span>
						{row.original.invitedByName ? (
							<span className="hidden text-xs text-muted-foreground [[data-hidden-columns~=invited\_by]_&]:block">
								{t('invited-by')}: {row.original.invitedByName}
							</span>
						) : null}
						<span className="hidden pt-0.5 [[data-hidden-columns~=expires\_at]_&]:block">
							<span className="text-xs text-muted-foreground">
								{t('expires')}:{' '}
							</span>
							{renderExpiry(row.original.expiresAt, locale)}
						</span>
					</div>
				</div>
			);
		},
	},
	{
		id: 'role_name',
		header: t('role'),
		accessorKey: 'roleName',
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.role, width: 200, hideBelow: 1280 },
		cell: ({ row }) => <InvitationRolesCell invitation={row.original} />,
	},
	{
		id: 'invited_by',
		header: t('invited-by'),
		accessorKey: 'invitedByName',
		enableSorting: false,
		meta: { icon: COLUMN_ICONS.invitedBy, width: 150, hideBelow: 1366 },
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
			hideBelow: 1024,
			cellClassName: 'whitespace-nowrap',
		},
		cell: ({ row }) => renderExpiry(row.original.expiresAt, locale),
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
			renderInvitationActions(row.original, {
				t,
				isRevokePending,
				onRevoke,
				mayRevoke,
			}),
	},
];
