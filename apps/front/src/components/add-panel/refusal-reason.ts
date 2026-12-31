/** The server's refusal codes (a code of the bulk answer, or the response key) and their short text. */
export const SHORT_REASONS: ReadonlyMap<string, string> = new Map([
	['already_assigned', 'refused-already-assigned'],
	['max_roles_exceeded', 'refused-max-roles'],
	['not_found', 'refused-not-member'],
	['tenant-not-found', 'refused-not-found'],
	['user-not-found', 'refused-user-gone'],
	['user-has-staff-account', 'refused-staff-account'],
	['user-already-member-of-tenant', 'refused-already-member'],
	['aggregator-account-not-importable', 'refused-left-service'],
	['tenant-seat-limit-reached', 'refused-seat-limit'],
]);

/** « Refusée · A déjà ce rôle »: short enough for a phone. An unknown code, or a limit that did not come, is « Refusée » alone, never the raw code. */
export const shortRefusal = (
	t: (key: string, options?: Record<string, string | number>) => string,
	code: string,
	limit?: number | null,
	vars: Record<string, string> = {},
): string => {
	const refused = t('refused');
	const key = SHORT_REASONS.get(code);
	if (!key || (key === 'refused-seat-limit' && limit == null)) {
		return refused;
	}

	return `${refused} · ${t(key, { count: limit ?? 0, ...vars })}`;
};
