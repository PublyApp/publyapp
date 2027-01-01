import {
	STAFF_TENANT_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';

/** What the viewer may do to the organisations of the list, one answer per action. */
export type TenantListRights = {
	suspend: boolean;
	reactivate: boolean;
	delete: boolean;
	restore: boolean;
};

/** The list's rights, read once for the whole table (and warmed by the loader), not per row. */
export const useTenantListRights = () => {
	const { can } = useStaffRights();
	const rights: TenantListRights = {
		suspend: can(STAFF_TENANT_PERMISSION.suspend),
		reactivate: can(STAFF_TENANT_PERMISSION.reactivate),
		delete: can(STAFF_TENANT_PERMISSION.delete),
		restore: can(STAFF_TENANT_PERMISSION.restore),
	};
	return {
		rights,
		mayCreate: can(STAFF_TENANT_PERMISSION.create),
		/** Some change right is held: selection and the bulk bar make sense. */
		maySelect: Object.values(rights).some(Boolean),
	};
};
