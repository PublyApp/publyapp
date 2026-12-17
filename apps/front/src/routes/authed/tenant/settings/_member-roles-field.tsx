import { Controller, useFormContext } from 'react-hook-form';
import { RolePicker } from '~/components/roles/role-picker';
import type { RolePickerOption } from '~/components/roles/role-picker-options';

import { useMemberRoles } from './_use-member-roles';

/** A member form's roles field (invite, change roles): the shared picker over the tenant roles
 * query. The form keeps the picked options, so a chip never loses its label
 * when its role leaves the loaded page. */
export const MemberRolesField = ({
	tenantId,
	name,
	label,
	isActorFullAccess,
	hint,
}: {
	tenantId: string;
	name: string;
	label: string;
	isActorFullAccess: boolean;
	/** A neutral line under the picker. */
	hint?: string;
}) => {
	const { control } = useFormContext();
	const roles = useMemberRoles({ tenantId, isActorFullAccess });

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
					hint={hint}
				/>
			)}
		/>
	);
};
