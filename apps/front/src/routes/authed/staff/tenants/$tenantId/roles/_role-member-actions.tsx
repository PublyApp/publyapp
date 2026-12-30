import { IconUserMinus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import type { StaffTenantRoleMemberRow } from '~/lib/query/staff-tenant-roles';

/** The ⋯ menu of a role member: the way to take the role away (adding is the header's panel). */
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
			testId={`staff-tenant-role-member-actions-${member.id}`}
		>
			<DropdownMenuItem
				data-testid={`staff-tenant-role-member-remove-${member.id}`}
				onClick={() => onRemove(member)}
			>
				<IconUserMinus className="size-[15px]" />
				{t('role-member-remove')}
			</DropdownMenuItem>
		</DataTableRowActions>
	);
};
