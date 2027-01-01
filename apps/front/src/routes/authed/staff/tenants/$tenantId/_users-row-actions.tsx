import {
	IconEye,
	IconPencil,
	IconRefresh,
	IconTrash,
	IconUserX,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getNormalizedTenantUserStatus } from '~/components/members/member-status-rule';
import { DataTableRowActions } from '~/components/table/row-actions';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	DropdownMenuItem,
	DropdownMenuSeparator,
} from '~/components/ui/dropdown-menu';
import { lifecycleConfirmTone } from '~/lib/lifecycle-action-variant';
import {
	STAFF_TENANT_MEMBER_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import {
	useReactivateStaffTenantUserMutation,
	useRemoveStaffTenantUserMutation,
	useSuspendStaffTenantUserMutation,
	type StaffTenantUserRow,
} from '~/lib/query/staff-tenant-users';
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

type TenantUserPendingAction = 'suspend' | 'reactivate' | 'remove' | null;

// Extracted from an IIFE for publy/no-iife (#1310): plain helper over the
// pending action, called during render.
type TenantUserActionDialogCopy = {
	title: string;
	description: string;
	confirmLabel: string;
};

const getTenantUserActionDialogCopy = (
	action: TenantUserPendingAction,
	t: (key: string) => string,
): TenantUserActionDialogCopy => {
	if (action === 'suspend') {
		return {
			title: t('suspend'),
			description: t('suspend-tenant-user-description'),
			confirmLabel: t('suspend'),
		};
	}
	if (action === 'reactivate') {
		return {
			title: t('reactivate'),
			description: t('reactivate-tenant-user-description'),
			confirmLabel: t('reactivate'),
		};
	}
	return {
		title: t('remove-user-from-tenant'),
		description: t('confirm-remove-user-from-tenant-details'),
		confirmLabel: t('remove-user-from-tenant'),
	};
};

/** What this row offers: the route permission and the API's answer for this member, asked together. */
const useRowRights = (user: StaffTenantUserRow) => {
	const rights = useStaffRights();
	const status = getNormalizedTenantUserStatus(user.status);
	const mayChangeStatus = rights.can(
		STAFF_TENANT_MEMBER_PERMISSION.update,
		user,
	);

	return {
		canSuspend: mayChangeStatus && status === 'active',
		canReactivate: mayChangeStatus && status === 'suspended',
		mayEdit:
			rights.can(STAFF_TENANT_MEMBER_PERMISSION.update) && user.canBeEdited,
		mayRemove: rights.can(STAFF_TENANT_MEMBER_PERMISSION.remove, user),
	};
};

export const TenantUserRowActions = ({
	tenantId,
	user,
	onSessionExpired,
}: {
	tenantId: string;
	user: StaffTenantUserRow;
	onSessionExpired: () => void;
}) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const [pendingAction, setPendingAction] =
		useState<TenantUserPendingAction>(null);
	const suspendMutation = useSuspendStaffTenantUserMutation();
	const reactivateMutation = useReactivateStaffTenantUserMutation();
	const removeMutation = useRemoveStaffTenantUserMutation();

	const { canSuspend, canReactivate, mayEdit, mayRemove } = useRowRights(user);
	const isActionPending =
		suspendMutation.isPending ||
		reactivateMutation.isPending ||
		removeMutation.isPending;

	// Strategy as a table: one mutation per confirmed action.
	const mutationByAction = {
		suspend: suspendMutation,
		reactivate: reactivateMutation,
		remove: removeMutation,
	};

	const invalidateTenantUserQueries = () =>
		invalidateAllStaffTenantScopes(queryClient);

	const performAction = async (action: 'suspend' | 'reactivate' | 'remove') => {
		try {
			await mutationByAction[action].mutateAsync({
				tenantId,
				userId: user.id,
			});
		} catch (error) {
			setPendingAction(null);
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
				return;
			}
			// A refusal says the row's actions are out of date: read again, never waiting.
			void invalidateTenantUserQueries();
			return;
		}

		setPendingAction(null);
		await invalidateTenantUserQueries();
	};

	const dialogConfig = getTenantUserActionDialogCopy(pendingAction, t);

	return (
		<div className="flex flex-col items-center gap-1">
			<DataTableRowActions
				ariaLabel={t('actions-for', {
					name: user.displayName,
				})}
				testId={`staff-tenant-user-actions-${user.id}`}
			>
				<DropdownMenuItem
					render={
						<Link
							to="/staff/tenants/$tenantId/users/$userId"
							params={{ tenantId, userId: user.id }}
						/>
					}
				>
					<IconEye className="size-[15px]" />
					{t('view-details')}
				</DropdownMenuItem>
				{mayEdit ? (
					<DropdownMenuItem
						render={
							<Link
								to="/staff/tenants/$tenantId/users/$userId/edit"
								params={{ tenantId, userId: user.id }}
							/>
						}
					>
						<IconPencil className="size-[15px]" />
						{t('edit')}
					</DropdownMenuItem>
				) : null}
				{canReactivate ? (
					<DropdownMenuItem
						disabled={isActionPending}
						onClick={() => setPendingAction('reactivate')}
					>
						<IconRefresh className="size-[15px]" />
						{t('reactivate')}
					</DropdownMenuItem>
				) : null}
				{canSuspend ? (
					<DropdownMenuItem
						variant="destructive"
						disabled={isActionPending}
						onClick={() => setPendingAction('suspend')}
					>
						<IconUserX className="size-[15px]" />
						{t('suspend')}
					</DropdownMenuItem>
				) : null}
				{mayRemove ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant="destructive"
							disabled={isActionPending}
							onClick={() => setPendingAction('remove')}
						>
							<IconTrash className="size-[15px]" />
							{t('remove-user-from-tenant')}
						</DropdownMenuItem>
					</>
				) : null}
			</DataTableRowActions>

			<ConfirmDialog
				isOpen={pendingAction !== null}
				title={dialogConfig.title}
				description={dialogConfig.description}
				confirmLabel={dialogConfig.confirmLabel}
				isPending={isActionPending}
				tone={lifecycleConfirmTone(pendingAction)}
				finalFocus={() =>
					document.querySelector<HTMLElement>(
						`[data-testid="staff-tenant-user-actions-${user.id}"]`,
					)
				}
				onConfirm={() => {
					if (pendingAction) {
						void performAction(pendingAction);
					}
				}}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						setPendingAction(null);
					}
				}}
			>
				<p className="text-sm font-medium [overflow-wrap:anywhere]">
					{user.displayName}
				</p>
			</ConfirmDialog>
		</div>
	);
};
