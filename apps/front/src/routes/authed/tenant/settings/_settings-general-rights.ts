import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';

/** The viewer's rights on the general settings: waiting for them, or known. A
 * failed request locks nothing: the API stays the judge of the save. */
export const useSettingsGeneralRights = () => {
	const { status, can } = usePermissions();
	return {
		isLoading: status === 'pending',
		isLocked: status === 'ready' && !can(TENANT_PERMISSION.settingsEdit),
	};
};
