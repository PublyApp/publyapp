import { createFileRoute } from '@tanstack/react-router';
import { View403 } from '~/components/error-views/View403';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	TENANT_ROLES_PAGE_SIZE,
	TENANT_ROLES_SORT,
	tenantRolesApi,
} from '~/lib/query/tenant-roles';
import {
	resolveWorkspaceTenantIdFromCache,
	tenantsForPickerQueryOptions,
	useResolvedWorkspaceTenantId,
} from '~/lib/query/tenants-for-picker';

import { WorkspacePageHeader } from '../_workspace-page-parts';
import { RolePermissionsCard } from './_role-permissions-card';
import { RolesListCard } from './_roles-list-card';

type RolesSearch = { role?: string };

const ROUTE_ID = '/_authed-layout/tenant/settings/roles';

/** The page's queries; the loader warms the list's first page and, when a role
 * is selected in the URL, its matrix. */
const tenantRolesPageQueries = ({
	tenantId,
	roleId,
	language,
}: {
	tenantId: string;
	roleId: string | undefined;
	language: string;
}) => {
	const list = {
		roles: {
			options: tenantRolesApi.roles,
			variables: {
				tenantId,
				size: TENANT_ROLES_PAGE_SIZE,
				...TENANT_ROLES_SORT,
			},
		},
		picker: { options: tenantsForPickerQueryOptions, variables: {} },
	};
	if (roleId === undefined) {
		return list;
	}

	return {
		...list,
		permissionKeys: {
			options: tenantRolesApi.permissionKeys,
			variables: { tenantId, roleId },
		},
		catalog: {
			options: tenantRolesApi.catalog,
			variables: { tenantId, language },
		},
	};
};

/** Read-only org roles: the role list and the permission matrix of one role. */
const TenantSettingsRolesPage = () => {
	const tenantId = useResolvedWorkspaceTenantId();
	const { role } = Route.useSearch();
	// preload-exempt: session-stable permission gate mounted by the app shell, fetched once per workspace tenant
	const permissions = usePermissions();

	if (
		permissions.status !== 'pending' &&
		!permissions.can(TENANT_PERMISSION.rolesView)
	) {
		return <View403 embedded />;
	}

	return (
		<div className="space-y-5" data-testid="tenant-settings-roles-page">
			<WorkspacePageHeader titleKey="roles-and-permissions" />
			<RolesListCard tenantId={tenantId} />
			{role === undefined ? null : (
				<RolePermissionsCard tenantId={tenantId} roleId={role} />
			)}
		</div>
	);
};

export const Route = createFileRoute(ROUTE_ID)({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'settings', to: '/tenant/settings' },
			{ kind: 'label', labelKey: 'roles-and-permissions' },
		],
		i18nNamespaces: ['settings'],
	},
	validateSearch: (search): RolesSearch =>
		typeof search.role === 'string' && search.role.length > 0
			? { role: search.role }
			: {},
	loaderDeps: ({ search }) => ({ role: search.role }),
	loader: ({ context, deps }) => {
		const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
		if (tenantId === null) {
			return;
		}
		preloadRouteQueries(
			context.queryClient,
			tenantRolesPageQueries({
				tenantId,
				roleId: deps.role,
				language: context.locale,
			}),
		);
	},
	component: TenantSettingsRolesPage,
});
