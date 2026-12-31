import { Tabs } from '@radandevist/radan-ui/tabs';
import { IconArrowLeft } from '@tabler/icons-react';
import { Link, Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { AddPeopleFlow } from '~/components/add-panel/use-add-people-flow';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	STAFF_TENANT_ROLE_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import type { StaffTenantRoleDetails } from '~/lib/query/staff-tenant-roles';
import type { StaffTenantDetails } from '~/lib/query/staff-tenants';
import { displayRoleName } from '~/lib/roles/display-role';

import { keepRoleEditFlag } from '../_role-details-search';
import { RoleEditDetailsDrawer } from '../_role-edit-details-drawer';
import { RoleIdentityHeader } from '../_role-identity-header';
import { RoleTenantBand } from '../_role-tenant-band';
import { AssignMembersDrawer } from './_assign-members-drawer';
import {
	StaffTenantRoleDetailsContext,
	type StaffTenantRoleDetailsContextValue,
} from './_details-context';
import type { RoleSection } from './_sections';
import { ROLE_SECTION_ROUTES } from './_sections';

type RoleDetailsViewProps = {
	tenantId: string;
	roleId: string;
	tenant: StaffTenantDetails;
	role: StaffTenantRoleDetails;
	permissionKeys: string[];
	activeSection: RoleSection;
	assign: AddPeopleFlow;
	detailsContextValue: StaffTenantRoleDetailsContextValue;
	pendingDelete: boolean;
	isDeletePending: boolean;
	onDeleteConfirm: () => void;
	onPendingDeleteChange: (isOpen: boolean) => void;
	isEditDrawerOpen: boolean;
	onEditDrawerOpenChange: (isOpen: boolean) => void;
	onEditDirtyChange: (isDirty: boolean) => void;
	onSessionExpired: () => void;
	blockerStatus: string;
	onBlockerProceed: (() => void) | undefined;
	onBlockerReset: (() => void) | undefined;
};

/** The tenant-role detail layout's chrome: back link, tenant band, identity
 * header, section nav, the section `<Outlet />`, and the modal layer. Split out
 * of the route file for `react-doctor/no-giant-component`; markup is
 * unchanged. */
export const RoleDetailsView = ({
	tenantId,
	roleId,
	tenant,
	role,
	permissionKeys,
	activeSection,
	assign,
	detailsContextValue,
	pendingDelete,
	isDeletePending,
	onDeleteConfirm,
	onPendingDeleteChange,
	isEditDrawerOpen,
	onEditDrawerOpenChange,
	onEditDirtyChange,
	onSessionExpired,
	blockerStatus,
	onBlockerProceed,
	onBlockerReset,
}: RoleDetailsViewProps) => {
	const { t } = useTranslation('staff-tenant-roles');
	// An address (`?edit=1`) never opens the drawer for a viewer who may not edit.
	const mayEdit = useStaffRights().can(STAFF_TENANT_ROLE_PERMISSION.update);
	const roleSectionTabs: {
		section: RoleSection;
		label: string;
		count?: number;
	}[] = [
		{ section: 'overview', label: t('common:overview') },
		{
			section: 'permissions',
			label: t('common:permissions'),
			count: permissionKeys.length,
		},
		{
			section: 'members',
			label: t('common:members'),
			count: role.userAccountCount,
		},
	];

	return (
		<div
			className="publy-detail-page flex w-full flex-col gap-5"
			data-testid="staff-tenant-role-details-page"
		>
			<Link
				to="/staff/tenants/$tenantId/roles"
				params={{ tenantId }}
				className="publy-back-link"
			>
				<IconArrowLeft aria-hidden="true" className="size-3" />
				{t('back-to-tenant-roles', { name: tenant.name })}
			</Link>

			<RoleTenantBand tenant={tenant} tenantId={tenantId} />

			<RoleIdentityHeader
				role={role}
				permissionCount={permissionKeys.length}
				onEdit={() => onEditDrawerOpenChange(true)}
				assign={assign}
			/>

			<Tabs value={activeSection}>
				<Tabs.List
					aria-label={t('role-sections')}
					data-testid="staff-tenant-role-tabs"
				>
					{roleSectionTabs.map(({ section, label, count }) => (
						<Tabs.Tab
							key={section}
							value={section}
							render={
								<Link
									to={ROLE_SECTION_ROUTES[section]}
									params={{ tenantId, roleId }}
									// The Overview link's path is a PREFIX of every other
									// section's: sections are mutually exclusive.
									activeOptions={{ exact: true }}
									// The edit drawer's `?edit=1` flag is view state of the
									// layout, which survives a section switch: carry it across.
									search={keepRoleEditFlag}
								/>
							}
						>
							{label}
							{count === undefined ? null : <Tabs.Count>{count}</Tabs.Count>}
						</Tabs.Tab>
					))}
				</Tabs.List>
			</Tabs>

			<ConfirmDialog
				isOpen={pendingDelete}
				title={t('common:delete-tenant-role-confirm-title')}
				description={t('common:confirm-delete-tenant-role-description')}
				confirmLabel={t('common:delete')}
				isPending={isDeletePending}
				onConfirm={onDeleteConfirm}
				onOpenChange={onPendingDeleteChange}
			/>

			<StaffTenantRoleDetailsContext.Provider value={detailsContextValue}>
				<Outlet />
			</StaffTenantRoleDetailsContext.Provider>

			<AssignMembersDrawer
				key={`assign-${tenantId}:${roleId}`}
				tenantId={tenantId}
				roleId={roleId}
				roleName={displayRoleName(role, t)}
				memberCount={tenant.usersCount}
				assign={assign}
				onSessionExpired={onSessionExpired}
			/>
			<RoleEditDetailsDrawer
				tenantId={tenantId}
				isOpen={isEditDrawerOpen && mayEdit}
				role={role}
				onOpenChange={onEditDrawerOpenChange}
				onSessionExpired={onSessionExpired}
				onDirtyChange={onEditDirtyChange}
				onSaved={() => onEditDrawerOpenChange(false)}
			/>
			<ConfirmDialog
				isOpen={blockerStatus === 'blocked'}
				title={t('common:unsaved-changes-dialog-title')}
				description={t('common:unsaved-changes-dialog-description')}
				confirmLabel={t('common:leave-page')}
				cancelLabel={t('common:cancel')}
				tone="danger"
				onConfirm={() => onBlockerProceed?.()}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						onBlockerReset?.();
					}
				}}
			/>
		</div>
	);
};
