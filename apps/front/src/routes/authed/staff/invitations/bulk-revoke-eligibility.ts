/**
 * #1387 bulk-revoke eligibility for the staff invitations selection toolbar:
 * only PENDING invitations can be revoked (the API rejects the rest per-item).
 *
 * Statuses normally arrive already normalized through
 * `normalizeInvitationStatus`, but the comparison stays defensive
 * (trim + lowercase, like the #820 staff-users toolbar) so a raw backend
 * string can never silently flip eligibility.
 */
export type BulkRevokeEligibilityRow = {
	id: string;
	status: string | null | undefined;
	/** The API's answer for this viewer. */
	canRevoke: boolean;
};

const isPending = (status: BulkRevokeEligibilityRow['status']): boolean =>
	typeof status === 'string' && status.trim().toLowerCase() === 'pending';

export const getBulkRevokeEligibleIds = (
	rows: BulkRevokeEligibilityRow[],
): string[] => {
	const eligibleIds: string[] = [];

	for (const row of rows) {
		if (isPending(row.status) && row.canRevoke) {
			eligibleIds.push(row.id);
		}
	}

	return eligibleIds;
};

/** Why nothing can be revoked: no pending invitation, or none the viewer may revoke. */
export const getBulkRevokeNothingKey = (
	rows: BulkRevokeEligibilityRow[],
): string =>
	rows.some((row) => isPending(row.status))
		? 'invitation-bulk-revoke-none-allowed'
		: 'only-pending-invitations-can-be-revoked';

export type BulkRevokeSkipped = { notPending: number; noAccess: number };

/** Selected rows left out, by reason: no longer pending, or pending but not the viewer's to revoke. */
export const countBulkRevokeSkipped = (
	rows: BulkRevokeEligibilityRow[],
): BulkRevokeSkipped => {
	const pending = rows.filter((row) => isPending(row.status));

	return {
		notPending: rows.length - pending.length,
		noAccess: pending.filter((row) => !row.canRevoke).length,
	};
};
