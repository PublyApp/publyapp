import type { StaffTenantRow } from '~/lib/query/staff-tenants';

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
	(rows: readonly StaffTenantRow[], mayRestore: boolean) => string[]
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
	// Without the permission the item stays visible but nothing is eligible.
	restore: (rows, mayRestore) =>
		mayRestore ? ids(rows.filter((row) => row.deletedAt !== null)) : [],
};

export const bulkEligibleIds = (
	action: BulkAction | null,
	rows: readonly StaffTenantRow[],
	mayRestore: boolean,
): string[] => (action === null ? [] : ELIGIBLE_IDS[action](rows, mayRestore));
