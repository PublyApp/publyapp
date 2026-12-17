import { z } from 'zod';

import { PASSWORD_MIN_LENGTH } from '@org/shared-ts/lib/auth-password-policy';

export type ChangePasswordValues = {
	currentPassword: string;
	newPassword: string;
	confirmPassword: string;
};

export const CHANGE_PASSWORD_DEFAULTS: ChangePasswordValues = {
	currentPassword: '',
	newPassword: '',
	confirmPassword: '',
};

// The current password gets no strength rule: it only has to match what the
// API stores. The new one is length-only, like the API's own rule.
export const getChangePasswordSchema = (t: (key: string) => string) =>
	z
		.object({
			currentPassword: z
				.string()
				.min(1, t('account:current-password-required')),
			newPassword: z
				.string()
				.min(PASSWORD_MIN_LENGTH, t('account:password-too-short')),
			confirmPassword: z
				.string()
				.min(1, t('account:confirm-password-required')),
		})
		.refine((values) => values.newPassword === values.confirmPassword, {
			message: t('account:passwords-do-not-match'),
			path: ['confirmPassword'],
		});
