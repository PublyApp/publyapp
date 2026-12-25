import { useId, useMemo } from 'react';
import { Controller, type Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { renderFieldHelper } from '~/components/field/field-helper-text';
import { EditablePermissionMatrix } from '~/components/permissions/editable-permission-matrix';
import { buildStaffTenantPermissionCatalogGroups } from '~/lib/query/staff-tenant-roles';

import type { getNewStaffRoleSchema } from '@org/shared-ts/validations/staff-role.validations';

export type NewStaffRoleValues = z.infer<
	ReturnType<typeof getNewStaffRoleSchema>
>;

/** The new role's permissions: the shared matrix as one labelled group. The
 * label and its error sit above the matrix and take the focus on a refused
 * submit, so the message is on screen however long the list is. */
export const RolePermissionsField = ({
	control,
	catalog,
	isDisabled,
}: {
	control: Control<NewStaffRoleValues>;
	catalog: unknown;
	isDisabled: boolean;
}) => {
	const { t } = useTranslation('common');
	const id = useId();
	const labelId = `${id}-label`;
	const errorId = `${id}-error`;
	const groups = useMemo(
		() => buildStaffTenantPermissionCatalogGroups(catalog),
		[catalog],
	);

	return (
		<Controller
			name="permissions"
			control={control}
			render={({ field, fieldState: { error } }) => (
				<div
					role="group"
					aria-labelledby={labelId}
					aria-invalid={error ? true : undefined}
					aria-describedby={error ? errorId : undefined}
					className="space-y-2"
				>
					<div
						ref={field.ref}
						tabIndex={-1}
						className="scroll-mt-32 space-y-1 outline-none"
					>
						<p id={labelId} className="text-[13px] font-medium text-foreground">
							{t('permissions')}
						</p>
						{renderFieldHelper({
							helper: error?.message,
							isInvalid: Boolean(error),
							helperId: errorId,
						})}
					</div>
					<EditablePermissionMatrix
						groups={groups}
						value={field.value}
						onChange={field.onChange}
						baselineValue={[]}
						disabled={isDisabled}
					/>
				</div>
			)}
		/>
	);
};
