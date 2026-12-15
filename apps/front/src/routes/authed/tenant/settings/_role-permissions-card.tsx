import { IconCheck, IconMinus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import {
	buildStaffTenantPermissionGroupColumns,
	type StaffTenantPermissionGroup,
} from '~/lib/query/staff-tenant-roles';
import {
	TENANT_ROLES_PAGE_SIZE,
	TENANT_ROLES_SORT,
	useTenantPermissionCatalogQuery,
	useTenantRolePermissionKeysQuery,
	useTenantRolesQuery,
} from '~/lib/query/tenant-roles';
import { displayRoleName } from '~/lib/roles/display-role';
import { cn } from '~/lib/utils';

import { ReadOnlyBadge } from '../_workspace-page-parts';

const PermissionRow = ({
	label,
	permissionKey,
	granted,
}: {
	label: string;
	permissionKey: string;
	granted: boolean;
}) => {
	const { t } = useTranslation('settings');
	const Icon = granted ? IconCheck : IconMinus;

	return (
		<li
			data-testid={`tenant-permission-row-${permissionKey}`}
			data-granted={granted ? 'true' : 'false'}
			className="flex items-center gap-2.5 px-3 py-1.5 text-sm"
		>
			<Icon
				aria-hidden="true"
				className={cn(
					'size-3.5 shrink-0',
					granted ? 'text-primary' : 'text-muted-foreground',
				)}
			/>
			<span className={granted ? 'text-foreground' : 'text-muted-foreground'}>
				{label}
			</span>
			<span className="sr-only">
				{granted ? t('permission-granted') : t('permission-not-granted')}
			</span>
			<code className="ml-auto font-mono text-xs text-muted-foreground">
				{permissionKey}
			</code>
		</li>
	);
};

const ModuleSection = ({
	group,
	granted,
}: {
	group: StaffTenantPermissionGroup;
	granted: ReadonlySet<string>;
}) => {
	const grantedCount = group.options.filter((o) => granted.has(o.key)).length;

	return (
		<section
			className="flex flex-col gap-0.5"
			data-testid={`tenant-permission-module-${group.moduleKey}`}
		>
			<div className="flex items-center justify-between gap-3 rounded-[var(--publy-radius-sm)] bg-muted px-3 py-2">
				<h3 className="publy-type-section-title truncate">
					{group.moduleLabel}
				</h3>
				<span className="shrink-0 text-xs tabular-nums text-muted-foreground">
					{grantedCount} / {group.options.length}
				</span>
			</div>
			<ul className="flex flex-col">
				{group.options.map((option) => (
					<PermissionRow
						key={option.key}
						label={option.label}
						permissionKey={option.key}
						granted={granted.has(option.key)}
					/>
				))}
			</ul>
		</section>
	);
};

/** The catalog grouped by module, two columns, with the granted keys checked. */
const PermissionMatrix = ({
	groups,
	granted,
}: {
	groups: StaffTenantPermissionGroup[];
	granted: ReadonlySet<string>;
}) => {
	const columns = buildStaffTenantPermissionGroupColumns(groups);

	return (
		<div className="grid gap-4 lg:grid-cols-2">
			{columns.map((columnGroups, index) => (
				<div key={index} className="flex flex-col gap-4">
					{columnGroups.map((group) => (
						<ModuleSection
							key={group.moduleKey}
							group={group}
							granted={granted}
						/>
					))}
				</div>
			))}
		</div>
	);
};

/** The selected role's row, read from the first list page the loader warmed. */
const useSelectedRole = (tenantId: string | null, roleId: string) => {
	const { data } = useTenantRolesQuery({
		tenantId,
		size: TENANT_ROLES_PAGE_SIZE,
		...TENANT_ROLES_SORT,
	});

	return data?.rows.find((row) => row.id === roleId);
};

/** Read-only permission matrix of the role chosen in the list. */
export const RolePermissionsCard = ({
	tenantId,
	roleId,
}: {
	tenantId: string | null;
	roleId: string;
}) => {
	const { t, i18n } = useTranslation(['settings', 'common']);
	const role = useSelectedRole(tenantId, roleId);
	const catalogQuery = useTenantPermissionCatalogQuery({
		tenantId,
		language: i18n.language,
	});
	const keysQuery = useTenantRolePermissionKeysQuery({ tenantId, roleId });
	const grantedKeys = new Set(keysQuery.data?.keys ?? []);
	const allKeys = (catalogQuery.data ?? []).flatMap((group) =>
		group.options.map((option) => option.key),
	);
	// The system role grants every permission implicitly.
	const granted = role?.isFullAccess ? new Set(allKeys) : grantedKeys;

	return (
		<Card data-testid="tenant-settings-role-permissions">
			<CardHeader>
				<CardTitle>
					<h2>
						{role
							? t('role-permissions-title', { name: displayRoleName(role, t) })
							: t('common:permissions')}
					</h2>
				</CardTitle>
				<ReadOnlyBadge />
			</CardHeader>
			<CardContent>
				<QueryDisplay
					query={catalogQuery}
					isEmpty={(groups) => groups.length === 0}
					EmptySlot={
						<p className="text-sm text-muted-foreground">
							{t('common:no-permissions-available')}
						</p>
					}
				>
					{({ data: groups }) => (
						<QueryDisplay query={keysQuery}>
							<p
								className="mb-4 text-sm font-semibold text-foreground"
								data-testid="tenant-role-permissions-total"
							>
								{t('role-permissions-total', {
									count: granted.size,
									total: allKeys.length,
								})}
							</p>
							<PermissionMatrix groups={groups} granted={granted} />
						</QueryDisplay>
					)}
				</QueryDisplay>
			</CardContent>
		</Card>
	);
};
