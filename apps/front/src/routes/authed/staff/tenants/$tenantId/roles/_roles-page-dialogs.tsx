import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	STAFF_TENANT_ROLE_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import { displayRoleName } from '~/lib/roles/display-role';

import { RoleEditDetailsDrawer } from './_role-edit-details-drawer';
import { RoleFormDrawer } from './_role-form-drawer';
import type { RoleFormValues } from './_role-form-schema';
import type { RoleDrawers } from './_use-role-drawers';

type RolesPageDialogsProps = {
	tenantId: string;
	deleteTarget: StaffTenantRoleRow | null;
	isDeletePending: boolean;
	onDeleteConfirm: () => void;
	onDeleteDialogClose: () => void;
	drawers: RoleDrawers;
	/** Page-owned RHF store for the create drawer (develop #1306 contract):
	 * passed straight through instead of relaying dirtiness via callbacks. */
	createMethods: UseFormReturn<RoleFormValues>;
	onSessionExpired: () => void;
};

/** The tenant-roles list page's modal layer: the single-row delete confirm,
 * both drawers, and the shared unsaved-changes prompt. Split out of the route
 * file for `react-doctor/no-giant-component`; markup is unchanged. */
export const RolesPageDialogs = ({
	tenantId,
	deleteTarget,
	isDeletePending,
	onDeleteConfirm,
	onDeleteDialogClose,
	drawers,
	createMethods,
	onSessionExpired,
}: RolesPageDialogsProps) => {
	const { t } = useTranslation('common');
	const { edit, prompt } = drawers;
	// An address (`?create`, `?edit`) never opens a drawer the viewer may not use.
	const rights = useStaffRights();
	const mayCreate = rights.can(STAFF_TENANT_ROLE_PERMISSION.create);
	const mayEdit = rights.can(STAFF_TENANT_ROLE_PERMISSION.update);
	// The name stays while the window closes.
	const [shownTarget, setShownTarget] = useState(deleteTarget);
	if (deleteTarget && deleteTarget !== shownTarget) {
		setShownTarget(deleteTarget);
	}

	return (
		<>
			<ConfirmDialog
				isOpen={deleteTarget !== null}
				title={t('delete')}
				description={t('confirm-delete-tenant-role-description')}
				confirmLabel={t('delete')}
				isPending={isDeletePending}
				onConfirm={onDeleteConfirm}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						onDeleteDialogClose();
					}
				}}
			>
				{shownTarget ? (
					<p className="text-sm font-medium [overflow-wrap:anywhere]">
						{displayRoleName(shownTarget, t)}
					</p>
				) : null}
			</ConfirmDialog>

			{/* A fresh key per opening: the drawer's own state starts anew. */}
			<RoleFormDrawer
				key={`create-${tenantId}:${drawers.isCreateOpen}`}
				tenantId={tenantId}
				isOpen={drawers.isCreateOpen && mayCreate}
				methods={createMethods}
				onOpenChange={drawers.setCreateOpen}
				onSessionExpired={onSessionExpired}
				onSaved={drawers.onCreateSaved}
			/>

			{/* #972: the same drawer the detail page mounts, hosted here so the
			 * quick edit stays quick — the list underneath never unmounts, so its
			 * filters, cursor page, selection and scroll are exactly where the
			 * user left them when the drawer closes. */}
			{edit.role ? (
				<RoleEditDetailsDrawer
					tenantId={tenantId}
					isOpen={edit.isOpen && mayEdit}
					role={edit.role}
					onOpenChange={edit.setOpen}
					onSessionExpired={onSessionExpired}
					onDirtyChange={edit.onDirtyChange}
					onSaved={() => edit.setOpen(false)}
				/>
			) : null}

			<ConfirmDialog
				isOpen={prompt.isNavigationBlocked}
				title={t('unsaved-changes-dialog-title')}
				description={t('unsaved-changes-dialog-description')}
				confirmLabel={t('leave-page')}
				cancelLabel={t('cancel')}
				tone="danger"
				onConfirm={prompt.onLeavePage}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						prompt.onStayOnPage();
					}
				}}
			/>
		</>
	);
};
