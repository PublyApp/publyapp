import {
	STAFF_AUDIT_LOG_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';

/** The opener of the export, or nothing when the viewer may not export: the button is not offered. */
export const useAuditLogExportOpener = (open: () => void) => {
	const may = useStaffRights().can(STAFF_AUDIT_LOG_PERMISSION.export);
	return may ? open : undefined;
};
