import type { z } from 'zod';

import { LOOKUP_EMAIL_REGEX } from '../lib/email-shape';
import type { AppLocale } from '../lib/i18n/resources';
import {
	EMAIL_MAX_LENGTH,
	FIRST_NAME_MAX_LENGTH,
	LAST_NAME_MAX_LENGTH,
} from '../lib/user-identity-limits';
import type { ZodI18n } from '../lib/zod/zod-i18n';

/** The plain zod namespace; `ZodI18n` is a superset, so both server and
 * language-bound callers satisfy it. */
type ZodNamespace = typeof z;

export const getEmailFieldSchema = (z: ZodNamespace) => {
	return z.email().min(1).max(EMAIL_MAX_LENGTH);
};

/** Form-facing variant of `getEmailFieldSchema`: at most `EMAIL_MAX_LENGTH` characters,
 * then the e-mail format check with the caller's translated message. */
export const getEmailFieldSchemaWithMessage = (
	z: ZodNamespace,
	message: string,
) => {
	return z.string().max(EMAIL_MAX_LENGTH).pipe(z.email(message));
};

/** Sign in, reset and verify look an address up: they never refuse one the
 * database may already hold, so no length limit and the shape the import
 * accepts (accents and other alphabets included). A pasted space is dropped. */
export const getEmailLookupFieldSchema = (z: ZodNamespace) => {
	return z.string().trim().regex(LOOKUP_EMAIL_REGEX);
};

export const getEmailLookupFieldSchemaWithMessage = (
	z: ZodNamespace,
	message: string,
) => {
	return z.string().trim().regex(LOOKUP_EMAIL_REGEX, message);
};

const SPECIAL_CHAR_REGEX = /[`!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?~]/;

const getPasswordFieldSchema = (z: ZodI18n) => {
	const regexMap = {
		en: 'At least 8 chars and 1 special char',
		fr: 'Au moins 8 caractères dont 1 caractère spécial',
	} satisfies Record<AppLocale, string>;

	return z
		.string()
		.min(8)
		.max(64)
		.regex(new RegExp(SPECIAL_CHAR_REGEX), regexMap[z.locale]);
};

export const getLoginSchema = (z: ZodI18n) => {
	return z.object({
		email: getEmailLookupFieldSchema(z),
		password: getPasswordFieldSchema(z),
	});
};

export const getVerifyEmailSchema = (z: ZodI18n) => {
	return getLoginSchema(z).pick({ email: true });
};

export const getResetPasswordSchema = (z: ZodI18n) => {
	return z
		.object({
			newPassword: getPasswordFieldSchema(z),
			confirmPassword: getPasswordFieldSchema(z),
		})
		.refine(
			(data) => {
				return data.confirmPassword === data.newPassword;
			},
			{
				message: 'Passwords are not the same',
				path: ['confirmPassword'],
			},
		);
};

export const getSendEmailUpdateEmailSchema = (z: ZodI18n) => {
	return z.object({
		newEmail: getEmailFieldSchema(z),
	});
};

export const getRegisterSchema = (z: ZodI18n) => {
	return getLoginSchema(z).extend({
		email: getEmailFieldSchema(z),
		firstName: z.string().trim().min(1).max(FIRST_NAME_MAX_LENGTH),
		lastName: z.string().trim().min(1).max(LAST_NAME_MAX_LENGTH),
	});
};

export const getEmailFormSchema = (z: ZodI18n) => {
	return z.object({
		email: getEmailLookupFieldSchema(z),
	});
};

export const getRequestEmailVerificationSchema = (z: ZodI18n) => {
	return getEmailFormSchema(z);
};

// use server-side only. One schema serves both the email-verification and
// reset-password token checks (same `{ id, token }` wire contract); knip
// flags same-shape aliases as duplicate exports, so this is a single export.
export const getCheckTokenSchema = (z: ZodI18n) => {
	return z.object({
		token: z.string().min(1),
		id: z.string().min(1),
	});
};

export type LoginInput = z.infer<ReturnType<typeof getLoginSchema>>;
export type SignupInput = z.infer<ReturnType<typeof getRegisterSchema>>;
export type VerifyEmailInput = z.infer<ReturnType<typeof getVerifyEmailSchema>>;
export type ResetPasswordInput = z.infer<
	ReturnType<typeof getResetPasswordSchema>
>;
export type SendUpdateEmailFormInput = z.infer<
	ReturnType<typeof getSendEmailUpdateEmailSchema>
>;
