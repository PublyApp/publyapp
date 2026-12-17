import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import {
	displayRoleDescription,
	displayRoleName,
} from '~/lib/roles/display-role';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';

/** What the picker shows for one role. A `disabledReason` keeps the role
 * visible but not selectable and says why. */
export type RolePickerOption = {
	id: string;
	label: string;
	description: string | null;
	/** The organisation's default role: shown with a « Default » badge. */
	isDefault?: boolean;
	disabledReason?: string;
};

type Translate = (key: string) => string;

/** Adapter: an API role row -> a picker option, in the viewer's language. */
export const toRolePickerOption = (
	row: StaffTenantRoleRow,
	t: Translate,
	disabledReason?: string,
): RolePickerOption => {
	const option: RolePickerOption = {
		id: row.id,
		label: displayRoleName(row, t),
		description: displayRoleDescription(row, t),
	};
	if (row.isDefault) {
		option.isDefault = true;
	}
	if (disabledReason !== undefined) {
		option.disabledReason = disabledReason;
	}

	return option;
};

/** The picker's line for a failed roles query: the API cause, else `fallback`. */
export const toRoleLoadErrorMessage = (
	error: unknown,
	fallback: string,
): string | undefined =>
	error === null
		? undefined
		: getFailureMessage(toApiFailure(error), { fallback });
