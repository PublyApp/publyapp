/**
 * Single source of truth for the staff-user (`UserStatus`) label and tone.
 * The staff-users list, the identity header, the contact card and the role
 * users table all import from here.
 */

import { UserStatusObject, type UserStatus } from '@org/client-ts/models/index';

import {
	normalizeStatusToken,
	type StatusPillTone,
	type StatusPresentation,
} from './status-presentation';

type Translate = (key: string) => string;

/** Pill copy. `common:` stays explicit because the historical formatter asked
 * `common:status-*`: the same helper is called from a `common`-bound translator
 * and from `['staff-users', 'common']` ones, and both keep that lookup. */
const STAFF_USER_STATUS_PRESENTATION = {
	Suspended: { tone: 'danger', labelKey: 'common:status-suspended' },
	Active: { tone: 'success', labelKey: 'common:status-active' },
} satisfies Record<UserStatus, StatusPresentation>;

/** Staff list filter copy (FR plural: « Actifs », « Suspendus »). The filter
 * is built with the `common` translator, so the keys stay unprefixed. */
const STAFF_USER_LIST_STATUS_PRESENTATION = {
	Suspended: { tone: 'danger', labelKey: 'list-staff-status-suspended' },
	Active: { tone: 'success', labelKey: 'list-staff-status-active' },
} satisfies Record<UserStatus, StatusPresentation>;

const STAFF_USER_STATUS_VALUES = Object.values(UserStatusObject);

const findStaffUserStatus = (
	status: string | null | undefined,
): UserStatus | null => {
	const token = normalizeStatusToken(status);
	if (token === '') {
		return null;
	}
	for (const value of STAFF_USER_STATUS_VALUES) {
		if (normalizeStatusToken(value) === token) {
			return value;
		}
	}
	return null;
};

/** Internal helper: no surface outside this module needs the raw pair. */
const staffUserStatusPresentation = (
	status: string | null | undefined,
): StatusPresentation | null => {
	const value = findStaffUserStatus(status);
	if (value === null) {
		return null;
	}
	return STAFF_USER_STATUS_PRESENTATION[value];
};

export const staffUserStatusTone = (
	status: string | null | undefined,
): StatusPillTone => staffUserStatusPresentation(status)?.tone ?? 'neutral';

/** Staff-user pill label. Unknown / missing values use `status-unknown`,
 * exactly as the previous staff formatter did. */
export const formatStaffStatusLabel = (
	status: string | null | undefined,
	t: Translate,
): string => {
	const presentation = staffUserStatusPresentation(status);
	if (presentation === null) {
		return t('common:status-unknown');
	}
	return t(presentation.labelKey);
};

/** Staff list filter label. Unknown values stay raw, as the filter did. */
export const formatStaffUserListStatusLabel = (
	status: string | null | undefined,
	t: Translate,
): string => {
	const value = findStaffUserStatus(status);
	if (value === null) {
		return status ?? '';
	}
	return t(STAFF_USER_LIST_STATUS_PRESENTATION[value].labelKey);
};
