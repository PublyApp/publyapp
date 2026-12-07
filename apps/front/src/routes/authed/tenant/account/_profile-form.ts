import { z } from 'zod';
import type { AccountProfileUpdateInput } from '~/lib/query/tenant-account-profile';
import { isAbsoluteHttpUrl } from '~/lib/validation/url';

export const getAccountProfileSchema = (t: (key: string) => string) =>
	z.object({
		firstName: z.string().trim().max(128).or(z.literal('')),
		lastName: z.string().trim().max(128).or(z.literal('')),
		avatarUrl: z
			.string()
			.trim()
			.max(1024)
			.refine(
				(value) => !value || isAbsoluteHttpUrl(value),
				t('invalid-avatar-url'),
			),
		// Read-only display field; never submitted to the PATCH endpoint.
		email: z.string().trim().pipe(z.email()).or(z.literal('')),
	});

export type AccountProfileValues = z.infer<
	ReturnType<typeof getAccountProfileSchema>
>;

export const EDITABLE_FIELDS = ['firstName', 'lastName', 'avatarUrl'] as const;

/** The PATCH payload holding only the edited fields, or null when nothing changed. */
export const buildProfileUpdateInput = (
	tenantId: string,
	values: AccountProfileValues,
	dirtyFields: Partial<Record<(typeof EDITABLE_FIELDS)[number], unknown>>,
): AccountProfileUpdateInput | null => {
	const updateInput: AccountProfileUpdateInput = { tenantId };
	for (const field of EDITABLE_FIELDS) {
		if (dirtyFields[field]) {
			updateInput[field] = values[field].trim() || null;
		}
	}

	return Object.keys(updateInput).length > 1 ? updateInput : null;
};
