import type { StaffTenantRow } from '~/lib/query/staff-tenants';

import type { TenantListRights } from './_tenants-list-rights';

type BulkAction = 'suspend' | 'reactivate' | 'delete' | 'restore';

const TENANT_STATUS_ACTIVE = 'Active';
const TENANT_STATUS_SUSPENDED = 'Suspended';

const ids = (rows: readonly StaffTenantRow[]): string[] =>
	rows.map((row) => row.id);

const isLiveWithStatus = (row: StaffTenantRow, status: string): boolean =>
	row.deletedAt === null && row.status === status;

/** Which selected rows each bulk action applies to (strategy table). Live
 * lifecycle actions never target an archived row. `delete` is all-or-nothing:
 * it applies only when every selected row is a live suspended one. */
const ELIGIBLE_IDS: Record<
	BulkAction,
	(rows: readonly StaffTenantRow[]) => string[]
> = {
	suspend: (rows) =>
		ids(rows.filter((row) => isLiveWithStatus(row, TENANT_STATUS_ACTIVE))),
	reactivate: (rows) =>
		ids(rows.filter((row) => isLiveWithStatus(row, TENANT_STATUS_SUSPENDED))),
	delete: (rows) =>
		rows.length > 0 &&
		rows.every((row) => isLiveWithStatus(row, TENANT_STATUS_SUSPENDED))
			? ids(rows)
			: [],
	restore: (rows) => ids(rows.filter((row) => row.deletedAt !== null)),
};

/** The rows an action applies to; none when the viewer may not do it. */
export const bulkEligibleIds = (
	action: BulkAction | null,
	rows: readonly StaffTenantRow[],
	rights: TenantListRights,
): string[] =>
	action === null || !rights[action] ? [] : ELIGIBLE_IDS[action](rows);
