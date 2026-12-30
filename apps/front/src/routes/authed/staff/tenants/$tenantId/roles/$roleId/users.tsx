import { createFileRoute, redirect } from '@tanstack/react-router';

import { parseRoleDetailsSearchParams } from '../_role-details-search';

// Frozen legacy redirect: old links land on the Members tab (`?assign=1` opens the panel).
export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/roles/$roleId/users',
)({
	staticData: { crumbs: 'shell' },
	beforeLoad: ({ params, search }) => {
		throw redirect({
			to: '/staff/tenants/$tenantId/roles/$roleId/members',
			params,
			search: parseRoleDetailsSearchParams(search as Record<string, unknown>),
			replace: true,
		});
	},
	component: () => null,
});
