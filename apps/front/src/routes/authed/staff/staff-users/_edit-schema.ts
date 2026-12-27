import { z } from 'zod';
import { isAbsoluteHttpUrl } from '~/lib/validation/url';

import {
	AVATAR_URL_MAX_LENGTH,
	FIRST_NAME_MAX_LENGTH,
	LAST_NAME_MAX_LENGTH,
} from '@org/shared-ts/lib/user-identity-limits';

const STATUS_OPTIONS = ['Active', 'Suspended'] as const;

export { STATUS_OPTIONS };

export const getStaffUserEditSchema = (t: (key: string) => string) =>
	z.object({
		firstName: z
			.string()
			.trim()
			.max(FIRST_NAME_MAX_LENGTH, t('common:firstname-too-long'))
			.optional(),
		lastName: z
			.string()
			.trim()
			.max(LAST_NAME_MAX_LENGTH, t('common:lastname-too-long'))
			.optional(),
		avatarUrl: z
			.string()
			.trim()
			.max(AVATAR_URL_MAX_LENGTH, t('common:avatar-url-too-long'))
			.refine(
				(value) => !value || isAbsoluteHttpUrl(value),
				t('staff-users:invalid-url'),
			),
		email: z
			.string()
			.trim()
			.pipe(z.email(t('common:invalid-email-address')))
			.or(z.literal('')),
		status: z.enum(STATUS_OPTIONS),
		roleIds: z.array(z.string()),
	});

export type StaffUserEditValues = z.infer<
	ReturnType<typeof getStaffUserEditSchema>
>;

export const normalizeStatus = (
	value: string | null,
): StaffUserEditValues['status'] =>
	value === 'Suspended' ? 'Suspended' : 'Active';

export const ROLE_PAGE_SIZE = 20;
