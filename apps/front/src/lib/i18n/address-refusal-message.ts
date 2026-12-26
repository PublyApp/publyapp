import type { ValidationFailure } from '@org/shared-ts/lib/api-failure/types';

/** Refusals whose `errors` are keyed by the refused e-mail addresses. */
const ADDRESS_REFUSALS: ReadonlySet<string> = new Set([
	'user-has-staff-account',
	'user-has-tenant-or-project-accounts',
	'user-already-exists',
	'pending-invitation-exists',
	'too-many-roles-for-invitee',
]);

/**
 * The refused addresses and the cause in the user's language, or `undefined`
 * when the failure is not refused address by address.
 */
export const getAddressRefusalMessage = (
	failure: ValidationFailure,
	t: (key: string, options: { ns: string }) => string,
): string | undefined => {
	const { translationKey, fieldErrors } = failure;
	if (!translationKey || !ADDRESS_REFUSALS.has(translationKey)) {
		return undefined;
	}
	// A one-person request keys its errors by field name, not by address.
	const addresses = Object.keys(fieldErrors).filter((key) => key.includes('@'));
	if (addresses.length === 0) {
		return undefined;
	}
	return `${addresses.join(', ')} — ${t(translationKey, { ns: 'response-message' })}`;
};
