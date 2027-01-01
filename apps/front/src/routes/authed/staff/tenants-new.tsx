import { createFileRoute } from '@tanstack/react-router';
import { RequireStaffPermission } from '~/lib/permissions/require-staff-permission';
import { STAFF_TENANT_PERMISSION } from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';

import { TenantCreateForm } from './_tenants-new-form';

/** The page's query, declared once: the loader warms it and the page reads it. */
const tenantCreateQueries = () => ({
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
});

const StaffTenantCreateRoute = () => {
	const navigate = Route.useNavigate();
	return (
		<RequireStaffPermission permission={STAFF_TENANT_PERMISSION.create}>
			<TenantCreateForm navigate={navigate} />
		</RequireStaffPermission>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/tenants/new')({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'nav-tenants', to: '/staff/tenants' },
			{ kind: 'label', labelKey: 'common:new-organization' },
		],
	},
	loader: ({ context }) => {
		preloadRouteQueries(context.queryClient, tenantCreateQueries());
	},
	component: StaffTenantCreateRoute,
});
