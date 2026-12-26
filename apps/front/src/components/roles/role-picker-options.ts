import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import {
	displayRoleDescription,
	displayRoleName,
} from '~/lib/roles/display-role';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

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

/** The load error line: the API's cause, or `fallback` for a bare server status. */
export const toRoleLoadErrorMessage = (
	error: unknown,
	fallback: string,
): string | undefined => {
	if (error === null) {
		return undefined;
	}
	const failure = toApiFailure(error);
	const message = getLocalizedFailureMessage(failure, { fallback });
	const isBareServerText =
		'status' in failure && failure.status >= 500 && message === failure.title;

	return isBareServerText || !('title' in failure) ? fallback : message;
};
