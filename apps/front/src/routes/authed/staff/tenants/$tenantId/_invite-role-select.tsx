import { Controller, useFormContext } from 'react-hook-form';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { RolePicker } from '~/components/roles/role-picker';

import { useInviteRoleSource } from './_use-invite-role-source';

const toStringArray = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string')
		: [];

/** Staff side of the shared role picker: the form keeps role ids. */
export const InviteRoleSelect = ({
	tenantId,
	name,
	label,
	isDisabled = false,
}: {
	tenantId: string;
	name: string;
	label: string;
	isDisabled?: boolean;
}) => {
	const { control } = useFormContext();
	const roles = useInviteRoleSource(tenantId);

	if (roles.isFatal) {
		return <LogoutRedirect />;
	}

	return (
		<Controller
			name={name}
			control={control}
			render={({ field, fieldState }) => (
				<RolePicker
					label={label}
					options={roles.options}
					selected={roles.toSelected(toStringArray(field.value))}
					onSelectedChange={(next) =>
						field.onChange(next.map((option) => option.id))
					}
					search={roles.search}
					onSearchChange={roles.onSearchChange}
					status={roles.status}
					error={fieldState.error?.message ?? roles.error}
					onLoadMore={roles.onLoadMore}
					onRetry={roles.onRetry}
					isDisabled={isDisabled}
				/>
			)}
		/>
	);
};
