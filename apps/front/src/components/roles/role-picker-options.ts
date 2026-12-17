import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import {
	displayRoleDescription,
	displayRoleName,
} from '~/lib/roles/display-role';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';

/** One role as shown; a `disabledReason` keeps it visible but not selectable. */
export type RolePickerOption = {
	id: string;
	label: string;
	description: string | null;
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

/** The picker's line for a failed roles query: the API's own cause, else
 * `fallback` (the translated sentence, never a bare English status text). */
export const toRoleLoadErrorMessage = (
	error: unknown,
	fallback: string,
): string | undefined => {
	if (error === null) {
		return undefined;
	}
	const failure = toApiFailure(error);
	const message = getFailureMessage(failure, { fallback });
	// Only a server error's bare status text is replaced; a refusal says its cause.
	const isBareServerText =
		'status' in failure && failure.status >= 500 && message === failure.title;

	return isBareServerText || !('title' in failure) ? fallback : message;
};
