import { IconUserMinus } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import {
	type StaffTenantRoleMemberRow,
	useUnassignStaffTenantRoleUserMutation,
} from '~/lib/query/staff-tenant-roles';
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** Taking the role away from a member: asked first, then one call. */
export const useRemoveRoleMember = ({
	tenantId,
	roleId,
	onSessionExpired,
}: {
	tenantId: string;
	roleId: string;
	onSessionExpired: () => void;
}) => {
	const [pending, setPending] = useState<StaffTenantRoleMemberRow | null>(null);
	const unassign = useUnassignStaffTenantRoleUserMutation();
	const queryClient = useQueryClient();

	const confirm = async (): Promise<void> => {
		if (!pending) {
			return;
		}
		try {
			await unassign.mutateAsync({
				tenantId,
				roleId,
				userAccountId: pending.id,
			});
			setPending(null);
			void invalidateAllStaffTenantScopes(queryClient);
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
			}
		}
	};

	return {
		pending,
		isPending: unassign.isPending,
		request: setPending,
		cancel: () => setPending(null),
		confirm,
	};
};

/** The ⋯ menu of a role member: the way to take the role away. */
export const RoleMemberRowActions = ({
	member,
	onRemove,
}: {
	member: StaffTenantRoleMemberRow;
	onRemove: (member: StaffTenantRoleMemberRow) => void;
}) => {
	const { t } = useTranslation('common');

	return (
		<DataTableRowActions
			ariaLabel={t('actions-for', { name: member.displayName })}
		>
			<DropdownMenuItem onClick={() => onRemove(member)}>
				<IconUserMinus className="size-[15px]" />
				{t('role-member-remove')}
			</DropdownMenuItem>
		</DataTableRowActions>
	);
};

export const RemoveRoleMemberDialog = ({
	remove,
}: {
	remove: ReturnType<typeof useRemoveRoleMember>;
}) => {
	const { t } = useTranslation('common');

	return (
		<ConfirmDialog
			isOpen={remove.pending !== null}
			title={t('role-member-remove-title', {
				name: remove.pending?.displayName ?? '',
			})}
			description={t('role-member-remove-description')}
			confirmLabel={t('role-member-remove')}
			isPending={remove.isPending}
			tone="danger"
			onConfirm={() => void remove.confirm()}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					remove.cancel();
				}
			}}
		/>
	);
};
