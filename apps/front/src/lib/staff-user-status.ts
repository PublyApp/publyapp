import type { BadgeTone } from '@radandevist/radan-ui/badge';
/**
 * Single source of truth for the staff-user (`UserStatus`) label and tone:
 * the list, identity header, contact card and role users table read it.
 */

import type { UserStatus } from '@org/client-ts/models/index';

import {
	findByStatus,
	type Status,
	type Translate,
} from './status-presentation';

type StaffUserStatusEntry = {
	tone: BadgeTone;
	/** `common:` stays explicit: the historical formatter asked
	 * `common:status-*` from both a `common`-bound and a `['staff-users',
	 * 'common']` translator. */
	labelKey: string;
	listLabelKey: string;
};

const STAFF_USER_STATUSES = {
	Suspended: {
		tone: 'danger',
		labelKey: 'common:status-suspended',
		listLabelKey: 'list-staff-status-suspended',
	},
	Active: {
		tone: 'success',
		labelKey: 'common:status-active',
		listLabelKey: 'list-staff-status-active',
	},
} satisfies Record<UserStatus, StaffUserStatusEntry>;

export const staffUserStatusTone = (status: Status): BadgeTone =>
	findByStatus(STAFF_USER_STATUSES, status)?.tone ?? 'neutral';

/** Unknown / missing values use `status-unknown`, as the staff formatter did. */
export const formatStaffStatusLabel = (status: Status, t: Translate): string =>
	t(
		findByStatus(STAFF_USER_STATUSES, status)?.labelKey ??
			'common:status-unknown',
	);

/** Unknown values stay raw, as the list filter did. */
export const formatStaffUserListStatusLabel = (
	status: Status,
	t: Translate,
): string => {
	const entry = findByStatus(STAFF_USER_STATUSES, status);
	return entry ? t(entry.listLabelKey) : (status ?? '');
};
