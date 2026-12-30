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
	const [removed, setRemoved] = useState(false);
	const unassign = useUnassignStaffTenantRoleUserMutation();
	const queryClient = useQueryClient();

	const confirm = async (): Promise<void> => {
		if (!pending || unassign.isPending) {
			return;
		}
		try {
			await unassign.mutateAsync({
				tenantId,
				roleId,
				userAccountId: pending.id,
			});
			setRemoved(true);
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
		removed,
		request: (member: StaffTenantRoleMemberRow) => {
			setRemoved(false);
			setPending(member);
		},
		cancel: () => setPending(null),
		confirm,
	};
};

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
			// The row is gone: focus goes to the page's add button, else back to the row menu.
			finalFocus={
				remove.removed
					? () =>
							document.querySelector<HTMLElement>(
								'[data-testid="staff-tenant-role-add-members"]',
							)
					: undefined
			}
			onConfirm={() => void remove.confirm()}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					remove.cancel();
				}
			}}
		/>
	);
};
