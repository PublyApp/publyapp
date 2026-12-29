import { useTranslation } from 'react-i18next';
import { PermissionMatrix } from '~/components/permissions/permission-matrix';
import QueryDisplay from '~/components/query-display';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import {
	buildPermissionGroupColumns,
	type PermissionGroup,
} from '~/lib/permissions/permission-group-columns';
import {
	useTenantPermissionCatalogQuery,
	useTenantRoleQuery,
} from '~/lib/query/tenant-roles';
import { displayRoleName } from '~/lib/roles/display-role';
import { cn } from '~/lib/utils';

import { ReadOnlyBadge } from '../_workspace-page-parts';

const ModuleSection = ({
	group,
	granted,
}: {
	group: PermissionGroup;
	granted: ReadonlySet<string>;
}) => {
	const grantedCount = group.options.filter((o) => granted.has(o.key)).length;

	return (
		<PermissionMatrix.Group
			data-testid={`tenant-permission-module-${group.moduleKey}`}
		>
			<PermissionMatrix.GroupHeader>
				<PermissionMatrix.ModuleTitle moduleKey={group.moduleKey} />
				<PermissionMatrix.GroupCount>
					{grantedCount} / {group.options.length}
				</PermissionMatrix.GroupCount>
			</PermissionMatrix.GroupHeader>
			<PermissionMatrix.List>
				{group.options.map((option) => (
					<PermissionMatrix.Row
						key={option.key}
						data-testid={`tenant-permission-row-${option.key}`}
					>
						<PermissionMatrix.ReadOnlyLine>
							<PermissionMatrix.GrantedState
								granted={granted.has(option.key)}
							/>
							<span className="text-foreground">{option.label}</span>
							<PermissionMatrix.Key>{option.key}</PermissionMatrix.Key>
						</PermissionMatrix.ReadOnlyLine>
					</PermissionMatrix.Row>
				))}
			</PermissionMatrix.List>
		</PermissionMatrix.Group>
	);
};

/** The catalog grouped by module, two columns, with the granted keys checked. */
const GrantedMatrix = ({
	groups,
	keys,
}: {
	groups: PermissionGroup[];
	keys: readonly string[];
}) => {
	const { t } = useTranslation('settings');
	const granted = new Set(keys);
	const total = groups.flatMap((group) => group.options).length;

	return (
		<>
			<p
				className="mb-4 text-sm font-semibold text-foreground"
				data-testid="tenant-role-permissions-total"
			>
				{t('role-permissions-total', { count: keys.length, total })}
			</p>
			<PermissionMatrix.Root>
				{buildPermissionGroupColumns(groups).map((columnGroups) => (
					<PermissionMatrix.Column
						key={
							columnGroups.map((group) => group.moduleKey).join('+') || 'empty'
						}
					>
						{columnGroups.map((group) => (
							<ModuleSection
								key={group.moduleKey}
								group={group}
								granted={granted}
							/>
						))}
					</PermissionMatrix.Column>
				))}
			</PermissionMatrix.Root>
		</>
	);
};

/** The granted keys against the catalog, once the catalog is loaded. */
const CatalogMatrix = ({
	tenantId,
	keys,
}: {
	tenantId: string | null;
	keys: readonly string[];
}) => {
	const { t, i18n } = useTranslation('common');
	const catalogQuery = useTenantPermissionCatalogQuery({
		tenantId,
		language: i18n.language,
	});

	return (
		<QueryDisplay
			query={catalogQuery}
			isEmpty={(groups) => groups.length === 0}
			EmptySlot={
				<p className="text-sm text-muted-foreground">
					{t('common:no-permissions-available')}
				</p>
			}
		>
			{({ data: groups }) => <GrantedMatrix groups={groups} keys={keys} />}
		</QueryDisplay>
	);
};

/** Read-only permission matrix of the role chosen in the list. The name and
 * the full-access flag come from the role itself, never from a list page. */
export const RolePermissionsCard = ({
	tenantId,
	roleId,
}: {
	tenantId: string | null;
	roleId: string;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const roleQuery = useTenantRoleQuery({ tenantId, roleId });
	const role = roleQuery.data?.role;

	return (
		<Card
			data-testid="tenant-settings-role-permissions"
			className={cn('scroll-mt-20', !role && 'max-md:min-h-svh')}
		>
			<CardHeader>
				<CardTitle>
					<h2 tabIndex={-1}>
						{role
							? t('role-permissions-title', { name: displayRoleName(role, t) })
							: t('common:permissions')}
					</h2>
				</CardTitle>
				<ReadOnlyBadge />
			</CardHeader>
			<CardContent>
				<QueryDisplay query={roleQuery} isEmpty={(data) => data.role === null}>
					{({ data }) =>
						data.role?.isFullAccess ? (
							<PermissionMatrix.FullAccessNote data-testid="tenant-role-full-access-note" />
						) : (
							<CatalogMatrix tenantId={tenantId} keys={data.keys} />
						)
					}
				</QueryDisplay>
			</CardContent>
		</Card>
	);
};
