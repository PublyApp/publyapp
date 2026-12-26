import { z } from 'zod';
import { isAbsoluteHttpUrl } from '~/lib/validation/url';

import { EMAIL_MAX_LENGTH } from '@org/shared-ts/lib/user-identity-limits';

import {
	SEAT_OPTIONS,
	SEATS_FROM_VALUE,
	USER_ROLE_OPTIONS,
	type NewTenantRole,
} from './_tenants-new-types';
import { isValidTenantCode, trimTrailingHyphens } from './tenants-new-helpers';
import { isValidEmailAddress } from './tenants/tenant-organization-profile-fields';

export const getUserRole = (value: string | undefined): NewTenantRole =>
	value === USER_ROLE_OPTIONS[1] ? USER_ROLE_OPTIONS[1] : USER_ROLE_OPTIONS[0];

/** An email that says why it is wrong: missing, or not an address. */
const requiredEmail = (t: (key: string) => string) =>
	z
		.string()
		.trim()
		.max(EMAIL_MAX_LENGTH, { error: () => t('invalid-email-address') })
		.pipe(
			z.email({
				error: (issue) =>
					issue.input === '' ? t('email-required') : t('invalid-email-address'),
			}),
		);

/**
 * Name length mirrors the backend rule (`MustBeRequiredStringWithLength`,
 * min 5) so the client never accepts a name the server will reject. The
 * `parsedMembersCount` closure lets the max-seats check account for members
 * detected from an uploaded CSV/Excel file, which live outside RHF state.
 */
export const buildCreateTenantSchema = (
	t: (key: string) => string,
	getParsedMembersCount: () => number,
) =>
	z
		.object({
			name: z
				.string()
				.trim()
				.min(5, { message: t('tenant-name-too-short') })
				.max(256, { message: t('tenant-name-too-long') }),
			code: z
				.string()
				.trim()
				.transform(trimTrailingHyphens)
				.refine((value) => value.length === 0 || isValidTenantCode(value), {
					message: t('workspace-slug-invalid'),
				}),
			codeEdited: z.boolean(),
			seats: z.enum(SEAT_OPTIONS),
			customSeats: z.string(),
			maxUsers: z.coerce
				.number({ error: t('seats-required') })
				.int()
				.min(1, { message: t('seats-required') }),
			owners: z
				.array(
					z.object({
						email: requiredEmail(t),
					}),
				)
				.min(1, { message: t('at-least-one-owner-required') }),
			manualMembers: z.array(
				z.object({
					email: requiredEmail(t),
					role: z.enum(USER_ROLE_OPTIONS),
				}),
			),
			seedDefaultRole: z.boolean(),
			logoUrl: z
				.string()
				.trim()
				.max(2048, { message: t('logo-url-too-long') }),
			legalName: z
				.string()
				.trim()
				.max(256, { message: t('legal-name-too-long') }),
			description: z
				.string()
				.trim()
				.max(1024, { message: t('description-too-long') }),
			websiteUrl: z
				.string()
				.trim()
				.max(2048, { message: t('website-url-too-long') })
				.refine((value) => !value || isAbsoluteHttpUrl(value), {
					message: t('website-url-invalid'),
				}),
			billingEmail: z
				.string()
				.trim()
				.max(EMAIL_MAX_LENGTH, { message: t('billing-email-too-long') })
				.refine((value) => !value || isValidEmailAddress(value), {
					message: t('invalid-email-address'),
				}),
			supportEmail: z
				.string()
				.trim()
				.max(EMAIL_MAX_LENGTH, { message: t('support-email-too-long') })
				.refine((value) => !value || isValidEmailAddress(value), {
					message: t('invalid-email-address'),
				}),
			defaultLocale: z.string().trim(),
			timezone: z.string().trim(),
			notes: z
				.string()
				.trim()
				.max(4000, { message: t('notes-too-long') }),
		})
		.superRefine((values, context) => {
			const effectiveSeats = SEATS_FROM_VALUE(values.seats, values.customSeats);
			if (values.seats === 'custom' && effectiveSeats < 1) {
				context.addIssue({
					code: 'custom',
					path: ['customSeats'],
					message: t('seats-required'),
				});
			}
			const totalCount =
				values.owners.length +
				values.manualMembers.length +
				getParsedMembersCount();
			const cap = effectiveSeats > 0 ? effectiveSeats : values.maxUsers;
			if (totalCount > cap) {
				context.addIssue({
					code: 'custom',
					path: ['owners'],
					message: t('max-users-reached'),
				});
			}

			// The second occurrence of an address carries the error, on its own row.
			const seen = new Set<string>();
			const checkRow = (
				email: string,
				path: ['owners' | 'manualMembers', number, 'email'],
			) => {
				const key = email.trim().toLowerCase();
				if (key.length === 0) {
					return;
				}
				if (seen.has(key)) {
					context.addIssue({
						code: 'custom',
						path,
						message: t('each-user-must-have-a-unique-email'),
					});
				}
				seen.add(key);
			};
			for (const [index, owner] of values.owners.entries()) {
				checkRow(owner.email, ['owners', index, 'email']);
			}
			for (const [index, member] of values.manualMembers.entries()) {
				checkRow(member.email, ['manualMembers', index, 'email']);
			}
		});
