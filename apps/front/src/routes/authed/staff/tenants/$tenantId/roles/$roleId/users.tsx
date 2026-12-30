import { createFileRoute, redirect } from '@tanstack/react-router';

import { parseRoleDetailsSearchParams } from '../_role-details-search';

/**
 * Frozen legacy redirect stub: the role's members used to have a page of their
 * own, with its own add-members screen. Old links land on the Members tab,
 * where `?assign=1` opens the add panel.
 */
export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/roles/$roleId/users',
)({
	// Never renders, so it never supplies a trail.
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
