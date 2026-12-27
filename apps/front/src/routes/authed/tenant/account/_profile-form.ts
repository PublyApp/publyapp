import { z } from 'zod';
import { buildDirtyPatch } from '~/lib/forms/dirty-patch';
import type { AccountProfileUpdateInput } from '~/lib/query/tenant-account-profile';
import { isAbsoluteHttpUrl } from '~/lib/validation/url';

import {
	AVATAR_URL_MAX_LENGTH,
	FIRST_NAME_MAX_LENGTH,
	LAST_NAME_MAX_LENGTH,
} from '@org/shared-ts/lib/user-identity-limits';

export const getAccountProfileSchema = (t: (key: string) => string) =>
	z.object({
		firstName: z
			.string()
			.trim()
			.max(FIRST_NAME_MAX_LENGTH, t('common:firstname-too-long'))
			.or(z.literal('')),
		lastName: z
			.string()
			.trim()
			.max(LAST_NAME_MAX_LENGTH, t('common:lastname-too-long'))
			.or(z.literal('')),
		avatarUrl: z
			.string()
			.trim()
			.max(AVATAR_URL_MAX_LENGTH, t('common:avatar-url-too-long'))
			.refine(
				(value) => !value || isAbsoluteHttpUrl(value),
				t('account:invalid-avatar-url'),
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
	const patch = buildDirtyPatch(values, dirtyFields, EDITABLE_FIELDS);
	return Object.keys(patch).length > 0 ? { tenantId, ...patch } : null;
};
