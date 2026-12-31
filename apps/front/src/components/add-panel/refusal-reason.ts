import type { AddKind } from './add-items-panel';

/** The server's refusal codes (a code of the bulk answer, or the response key) and their short text. */
const SHORT_REASONS: ReadonlyMap<string, string> = new Map([
	['already_assigned', 'refused-already-assigned'],
	['max_roles_exceeded', 'refused-max-roles'],
	['not_found', 'refused-not-found'],
	['user_not_found', 'refused-user-gone'],
	['staff_account', 'refused-staff-account'],
	['user-already-member-of-tenant', 'refused-already-member'],
	['tenant-seat-limit-reached', 'refused-seat-limit'],
]);

/** « Refusé · A déjà ce rôle »: short enough for a phone. An unknown code is « Refusé » alone, never the raw code. */
export const shortRefusal = (
	t: (key: string, options?: { count: number }) => string,
	kind: AddKind,
	code: string,
	limit?: number | null,
): string => {
	const refused = t(`${kind}-refused`);
	const key = SHORT_REASONS.get(code);

	return key ? `${refused} · ${t(key, { count: limit ?? 0 })}` : refused;
};
