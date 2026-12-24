/**
 * Pure display formatters for the tenant-details surfaces. Kept out of
 * `_tenant-details-shell.tsx` so that file stays component-only
 * (react-doctor `only-export-components`); sibling routes import from here.
 *
 * The tenant status label and tone live in `~/lib/tenant-status.ts` — never
 * define a local copy here.
 */

/** Access is now binary: either the tenant's full-access role or not. The
 * role names themselves live on the row, so this only names the distinction. */
export const tenantUserAccessChipClassName = (isFullAccess: boolean): string =>
	isFullAccess
		? 'publy-detail-chip publy-detail-chip--amber'
		: 'publy-detail-chip publy-detail-chip--outline';

export {
	formatDateTime,
	formatMonthYear,
	formatShortDate,
	getRelativeTimeParts,
} from '~/utils/format-time';
