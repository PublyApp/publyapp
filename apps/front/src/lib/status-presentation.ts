/**
 * Shared vocabulary and lookup for the per-status modules: each owns one map
 * per status type, resolved here in any casing.
 */

/** The tone vocabulary `StatusPill` accepts. Lives in lib so status modules
 * do not import the component layer. */
export type StatusPillTone =
	| 'danger'
	| 'info'
	| 'neutral'
	| 'primary'
	| 'success'
	| 'warning';

export type Status = string | null | undefined;
export type Translate = (key: string) => string;

/** Lowercase token with separators removed, so `GloballySuspended`,
 * `globally_suspended` and `globally-suspended` compare equal. */
const normalizeStatusToken = (status: Status): string =>
	(status ?? '').replace(/[_\s-]+/g, '').toLowerCase();

/** The entry of the member `status` spells, in any casing; null if none. */
export const findByStatus = <Entry>(
	entries: Record<string, Entry>,
	status: Status,
): Entry | null => {
	const token = normalizeStatusToken(status);
	const match = Object.entries(entries).find(
		([member]) => normalizeStatusToken(member) === token,
	);
	return match?.[1] ?? null;
};
