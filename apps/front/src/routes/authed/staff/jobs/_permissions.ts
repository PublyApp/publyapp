import { toStaffPermissionGate } from '~/lib/permissions/use-has-staff-permission';
import { staffPermissionsApi } from '~/lib/query/permissions-api';

export type StaffJobPermissions = {
	isPending: boolean;
	loadError: boolean;
	canView: boolean;
	canRequeue: boolean;
	canUpdateSystemJob: boolean;
	canTriggerSystemJob: boolean;
};

/** Derives per-action gating from the caller's EFFECTIVE permission payload.
 * `GET /auth/scope-auth-data?scope=staff` flattens the staff user's role
 * grants into `permissions`. The permission-CATALOG endpoint
 * (`/staff/permissions/scopes/staff`) deliberately lists every definable key
 * for any staff session — never gate UI on it. Kiota models the union
 * response as `GetScopeAuthDataTenant`; the staff shape round-trips through
 * it, and the defensive `code === 'staff'` check keeps a stray tenant payload
 * from granting anything. */
export const useStaffJobPermissions = (): StaffJobPermissions => {
	const query = staffPermissionsApi.effective.useQuery();

	// A full-access staff account bypasses per-key checks (one rule, shared).
	const can = toStaffPermissionGate(query.data);

	return {
		isPending: query.isPending,
		loadError: query.isError,
		canView: can('staff.jobs.view'),
		canRequeue: can('staff.jobs.requeue'),
		canUpdateSystemJob: can('staff.jobs.system_job_update'),
		canTriggerSystemJob: can('staff.jobs.system_job_trigger'),
	};
};

/** Why an action is not available yet: rights loading, rights that failed to load (unknown, not refused), or refused. */
export const permissionReason = (
	t: (key: string) => string,
	permissions: Pick<StaffJobPermissions, 'isPending' | 'loadError'>,
): string => {
	if (permissions.isPending) {
		return t('action-permission-checking');
	}
	if (permissions.loadError) {
		return t('action-permission-unverified');
	}
	return t('action-permission-denied');
};
