/**
 * Shared vocabulary for the per-status modules (`tenant-status.ts`,
 * `tenant-user-status.ts`, `staff-user-status.ts`). A status presentation is
 * the single `{ tone, labelKey }` pair a surface renders; the modules own the
 * per-type maps so no screen redefines a label or a tone.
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

export type StatusPresentation = {
	tone: StatusPillTone;
	/** Resource key in the `common` namespace (without the `common:` prefix,
	 * except for the staff-user module which keeps its historical explicit
	 * prefix). */
	labelKey: string;
};

/**
 * Lowercase token with separators removed, so the PascalCase enum member
 * (`GloballySuspended`), the snake-case filter value (`globally_suspended`)
 * and the kebab-case spelling (`globally-suspended`) compare equal.
 */
export const normalizeStatusToken = (
	status: string | null | undefined,
): string => (status?.trim() ?? '').replace(/[_\s-]+/g, '').toLowerCase();
