import {
	IconAt,
	IconBuilding,
	IconCalendar,
	IconClock,
	IconCircleDashed,
	IconCrown,
	IconDots,
	IconFileText,
	IconHash,
	IconKey,
	IconMail,
	IconShieldLock,
	IconUserCircle,
	IconUserPlus,
	IconUsers,
} from '@tabler/icons-react';

/** The header icon of each kind of column of a `DataTable`, so the same kind
 * looks the same on every table. The `ListTable` screens still import their
 * own icons for the same kinds; they move to this map when they move to the
 * library table. */
export const COLUMN_ICONS = {
	person: IconUserCircle,
	email: IconMail,
	status: IconCircleDashed,
	role: IconShieldLock,
	access: IconCrown,
	permissions: IconKey,
	date: IconCalendar,
	expiry: IconClock,
	organization: IconBuilding,
	count: IconUsers,
	invitedBy: IconUserPlus,
	description: IconHash,
	account: IconAt,
	post: IconFileText,
	actions: IconDots,
} as const;
