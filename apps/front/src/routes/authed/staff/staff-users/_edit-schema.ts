import { z } from 'zod';
import { isAbsoluteHttpUrl } from '~/lib/validation/url';

const STATUS_OPTIONS = ['Active', 'Suspended'] as const;

export { STATUS_OPTIONS };

export const getStaffUserEditSchema = (t: (key: string) => string) =>
	z.object({
		firstName: z.string().trim().max(128).optional(),
		lastName: z.string().trim().max(128).optional(),
		avatarUrl: z
			.string()
			.trim()
			.max(1024)
			.refine(
				(value) => !value || isAbsoluteHttpUrl(value),
				t('staff-users:invalid-url'),
			),
		email: z.string().trim().pipe(z.email()).or(z.literal('')),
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
