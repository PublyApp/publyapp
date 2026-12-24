import { Controller, useFormContext } from 'react-hook-form';
import { RolePicker } from '~/components/roles/role-picker';
import type { RolePickerOption } from '~/components/roles/role-picker-options';

import { useInviteRoles } from './_use-invite-roles';

/** The invite form's roles field; the form keeps the picked options (labels). */
export const InviteRolesField = ({
	tenantId,
	name,
	label,
	isActorFullAccess,
}: {
	tenantId: string;
	name: string;
	label: string;
	isActorFullAccess: boolean;
}) => {
	const { control } = useFormContext();
	const roles = useInviteRoles({ tenantId, isActorFullAccess });

	return (
		<Controller
			name={name}
			control={control}
			render={({ field, fieldState }) => (
				<RolePicker
					label={label}
					options={roles.options}
					selected={field.value as RolePickerOption[]}
					onSelectedChange={field.onChange}
					search={roles.search}
					onSearchChange={roles.onSearchChange}
					status={roles.status}
					error={fieldState.error?.message ?? roles.error}
					onLoadMore={roles.onLoadMore}
					onRetry={roles.onRetry}
				/>
			)}
		/>
	);
};
