import { Badge } from '@radandevist/radan-ui/badge';
import { IconUserMinus } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import { DataTableRowActions } from '~/components/table/row-actions';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { PersonAvatar } from '~/components/ui/person-avatar';
import {
	STAFF_TENANT_MEMBER_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import type { toGlobalTenantUserCompanyRows } from '~/lib/query/staff-global-tenant-users';
import { formatTenantStatusLabel, tenantStatusTone } from '~/lib/tenant-status';
import { formatDateTime } from '~/utils/format-time';

import { useUnlinkTenantUserCompanies } from './_use-unlink-companies';

type OrganizationRow = ReturnType<typeof toGlobalTenantUserCompanyRows>[number];

/** Column definitions and the per-row remove confirm for the global tenant-user
 * organizations tab. Lives outside the route file so it exports only its Route
 * (react-doctor rung 2, #1417); tests import the builder directly from here. */
export const buildOrganizationColumns = (
	t: (key: string, options?: Record<string, unknown>) => string,
	locale: string,
	userId: string,
): ColumnDef<OrganizationRow>[] => {
	return [
		{
			id: 'name',
			header: t('name'),
			accessorKey: 'name',
			meta: { icon: COLUMN_ICONS.organization, width: 260 },
			cell: ({ row }) => (
				<div className="flex min-w-0 items-center gap-2.5">
					<PersonAvatar
						name={row.original.name}
						avatarUrl={row.original.logoUrl}
					/>
					<span className="truncate font-medium">{row.original.name}</span>
				</div>
			),
		},
		{
			id: 'is_full_access',
			header: t('access'),
			accessorKey: 'isFullAccess',
			meta: { icon: COLUMN_ICONS.access, width: 140, hideBelow: 768 },
			cell: ({ getValue }) => (
				<span className="text-sm">
					{formatTenantUserAccessLabel(getValue<boolean>(), t)}
				</span>
			),
		},
		{
			id: 'status',
			header: t('status'),
			accessorKey: 'status',
			meta: { icon: COLUMN_ICONS.status, width: 140 },
			cell: ({ getValue }) => {
				const status = getValue<string | null>() ?? '';
				const label = formatTenantStatusLabel(status, t);
				if (!label) {
					return null;
				}
				return <Badge tone={tenantStatusTone(status)}>{label}</Badge>;
			},
		},
		{
			id: 'member-since',
			header: t('member-since'),
			accessorKey: 'createdAt',
			meta: {
				icon: COLUMN_ICONS.date,
				width: 192,
				hideBelow: 1024,
				cellClassName: 'whitespace-nowrap',
			},
			cell: ({ getValue }) => (
				<span className="text-sm text-muted-foreground">
					{formatDateTime(getValue<Date | null>(), locale)}
				</span>
			),
		},
		{
			id: 'actions',
			header: () => <span className="sr-only">{t('actions')}</span>,
			enableSorting: false,
			meta: { icon: COLUMN_ICONS.actions, width: 40, align: 'center' },
			cell: ({ row }) => (
				<OrganizationRowActions userId={userId} row={row.original} />
			),
		},
	];
};

/** One organisation of the person as a phone card: the columns of the table
 * and the row menu at the end of the top line. */
export const makeOrganizationCard =
	(
		t: (key: string, options?: Record<string, unknown>) => string,
		locale: string,
		userId: string,
	): ((row: OrganizationRow) => DataTablePhoneCard) =>
	(row) => ({
		title: row.name,
		actions: <OrganizationRowActions userId={userId} row={row} />,
		figures: [
			{
				label: t('access'),
				value: formatTenantUserAccessLabel(row.isFullAccess, t),
			},
			{
				label: t('status'),
				value: formatTenantStatusLabel(row.status ?? '', t),
			},
			{
				label: t('member-since'),
				value: formatDateTime(row.createdAt, locale),
			},
		],
	});

/** Row menu (Compound: DataTableRowActions + DropdownMenuItem) whose single
 * action opens the shared ConfirmDialog; the dialog sits beside the menu so it
 * survives the dropdown closing. Same mutation as the bulk action. */
const OrganizationRowActions = ({
	userId,
	row,
}: {
	userId: string;
	row: OrganizationRow;
}) => {
	// The route permission and the API's answer for this membership, asked together.
	const rights = useStaffRights();
	if (!rights.can(STAFF_TENANT_MEMBER_PERMISSION.remove, row)) {
		return null;
	}

	return <OrganizationRowMenu userId={userId} row={row} />;
};

const OrganizationRowMenu = ({
	userId,
	row,
}: {
	userId: string;
	row: OrganizationRow;
}) => {
	const { t } = useTranslation('common');
	const [isOpen, setOpen] = useState(false);
	const { unlink, isPending, shouldLogout } =
		useUnlinkTenantUserCompanies(userId);

	const confirmRemove = async () => {
		await unlink([row.id], () => setOpen(false));
	};

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<>
			<DataTableRowActions
				ariaLabel={t('actions-for', { name: row.name })}
				testId={`tenant-user-company-actions-${row.id}`}
			>
				<DropdownMenuItem
					variant="destructive"
					disabled={isPending}
					onClick={() => setOpen(true)}
				>
					<IconUserMinus className="size-[15px]" />
					{t('remove-user-from-tenant')}
				</DropdownMenuItem>
			</DataTableRowActions>
			<ConfirmDialog
				isOpen={isOpen}
				title={t('remove-user-from-tenant')}
				description={t('confirm-remove-user-from-tenant-details')}
				confirmLabel={t('remove-from-organization-confirm')}
				tone="danger"
				finalFocus={() =>
					document.querySelector<HTMLElement>(
						`[data-testid="tenant-user-company-actions-${row.id}"]`,
					)
				}
				isPending={isPending}
				onConfirm={() => {
					void confirmRemove();
				}}
				onOpenChange={setOpen}
			>
				<p className="text-sm font-medium [overflow-wrap:anywhere]">
					{row.name}
				</p>
			</ConfirmDialog>
		</>
	);
};
