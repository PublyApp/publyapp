import {
	IconAt,
	IconCalendar,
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

/** The header icon of each kind of column, shared by every table so the same
 * kind looks the same everywhere. The `ListTable` screens use the same ones. */
export const COLUMN_ICONS = {
	person: IconUserCircle,
	email: IconMail,
	status: IconCircleDashed,
	role: IconShieldLock,
	access: IconCrown,
	permissions: IconKey,
	date: IconCalendar,
	count: IconUsers,
	invitedBy: IconUserPlus,
	description: IconHash,
	account: IconAt,
	post: IconFileText,
	actions: IconDots,
} as const;
