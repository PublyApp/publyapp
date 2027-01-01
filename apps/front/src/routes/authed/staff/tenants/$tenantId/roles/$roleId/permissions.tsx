import { createFileRoute } from '@tanstack/react-router';
import { preloadRouteQueries } from '~/lib/query/route-preload';

import { RolePermissionsTab } from '../_role-permissions-tab';
import { staffTenantRoleCrumbsBase } from './_crumbs';
import { useStaffTenantRoleDetailsContext } from './_details-context';
import { roleSectionQueries } from './_preload-spec';

const StaffTenantRolePermissionsSection = () => {
	const {
		tenantId,
		roleId,
		role,
		permissionKeys,
		permissionKeysRevision,
		permissionGroups,
		isCatalogPending,
		isCatalogError,
		catalogError,
		onPermissionsDirtyChange,
		onSessionExpired,
	} = useStaffTenantRoleDetailsContext();

	return (
		<RolePermissionsTab
			tenantId={tenantId}
			roleId={roleId}
			grantedKeys={permissionKeys}
			grantedRevision={permissionKeysRevision}
			permissionGroups={permissionGroups}
			isCatalogPending={isCatalogPending}
			isCatalogError={isCatalogError}
			catalogError={catalogError}
			isFullAccess={role.isFullAccess}
			onDirtyChange={onPermissionsDirtyChange}
			onSessionExpired={onSessionExpired}
		/>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/roles/$roleId/permissions',
)({
	staticData: {
		i18nNamespaces: ['staff-tenant-roles'],
		crumbs: (params) => [
			...staffTenantRoleCrumbsBase(params),
			{ kind: 'label', labelKey: 'common:permissions' },
		],
	},
	loader: ({ context }) => {
		preloadRouteQueries(context.queryClient, roleSectionQueries());
	},
	component: StaffTenantRolePermissionsSection,
});
