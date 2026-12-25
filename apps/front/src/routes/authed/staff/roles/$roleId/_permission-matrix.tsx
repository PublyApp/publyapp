import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { PermissionMatrix as Matrix } from '~/components/permissions/permission-matrix';
import {
	comparePermissionModuleLabels,
	type Translate,
} from '~/lib/permissions/permission-module-label';
import {
	flattenPermissionCatalog,
	getPermissionGroupKey,
} from '~/lib/query/staff-permission-format';
import type { StaffPermissionCatalog } from '~/lib/query/staff-roles';

type PermissionEntry = {
	key: string;
	name: string;
	description: string | null;
	groupKey: string;
};

type PermissionEntryGroup = {
	key: string;
	permissions: PermissionEntry[];
};

/** The catalog's permissions, completed by assigned keys the catalog does not
 * describe (a key no longer in the catalog still shows as granted). */
const toPermissionEntries = (
	catalog: StaffPermissionCatalog | undefined,
	assignedKeys: string[],
): PermissionEntry[] => {
	const entries: PermissionEntry[] = flattenPermissionCatalog(catalog).map(
		(permission) => ({
			key: permission.key,
			name: permission.name ?? permission.key,
			description: permission.description,
			groupKey: permission.moduleKey,
		}),
	);
	const knownKeys = new Set(entries.map((entry) => entry.key));

	for (const key of assignedKeys) {
		if (knownKeys.has(key)) {
			continue;
		}

		knownKeys.add(key);
		const groupKey = getPermissionGroupKey(key);
		entries.push({
			key,
			name: key,
			description: null,
			groupKey,
		});
	}

	return entries;
};

/** The key wraps instead of being cut by a narrow column. */
const KEY_WRAP =
	'ml-0 overflow-visible wrap-anywhere whitespace-normal text-muted-foreground';

const groupPermissionEntries = (
	entries: PermissionEntry[],
	t: Translate,
	language: string,
): PermissionEntryGroup[] => {
	const map = new Map<string, PermissionEntry[]>();
	for (const entry of entries) {
		const group = map.get(entry.groupKey) ?? [];
		group.push(entry);
		map.set(entry.groupKey, group);
	}

	const result = Array.from(map.entries()).map(([key, permissions]) => ({
		key,
		permissions,
	}));

	result.sort((left, right) =>
		comparePermissionModuleLabels(left.key, right.key, t, language),
	);
	return result;
};

/** Splits the groups into two visual columns of roughly equal line count. */
const splitGroupsInTwoHalves = (groups: PermissionEntryGroup[]) => {
	let totalLines = 0;
	for (const group of groups) {
		totalLines += group.permissions.length + 1;
	}

	const midpoint = Math.ceil(totalLines / 2);
	let accumulated = 0;
	const left: PermissionEntryGroup[] = [];
	const right: PermissionEntryGroup[] = [];

	for (const group of groups) {
		if (accumulated < midpoint) {
			left.push(group);
		} else {
			right.push(group);
		}
		accumulated += group.permissions.length + 1;
	}

	return { left, right };
};

// Extracted from the details route so the route file stays component-only
// for Fast Refresh (react-doctor `no-multi-component-file`).
export const PermissionMatrix = ({
	assignedKeys,
	catalog,
}: {
	assignedKeys: string[];
	catalog: StaffPermissionCatalog | undefined;
}) => {
	const { t, i18n } = useTranslation('common');
	const normalizedAssignedKeys = useMemo(
		() =>
			assignedKeys.flatMap((key) => {
				const trimmed = key.trim();
				return trimmed.length > 0 ? [trimmed] : [];
			}),
		[assignedKeys],
	);
	const assignedKeySet = useMemo(
		() => new Set(normalizedAssignedKeys),
		[normalizedAssignedKeys],
	);
	const allPermissions = useMemo(
		() => toPermissionEntries(catalog, normalizedAssignedKeys),
		[catalog, normalizedAssignedKeys],
	);
	const groups = useMemo(
		() => groupPermissionEntries(allPermissions, t, i18n.language),
		[allPermissions, t, i18n.language],
	);
	const { left: leftGroups, right: rightGroups } =
		splitGroupsInTwoHalves(groups);

	return (
		<Matrix.Root density="compact">
			{[leftGroups, rightGroups].map((columnGroups, columnIndex) => (
				<Matrix.Column key={columnIndex}>
					{columnGroups.map((group) => (
						<PermGroup
							key={group.key}
							group={group}
							assignedKeySet={assignedKeySet}
						/>
					))}
				</Matrix.Column>
			))}
		</Matrix.Root>
	);
};

const PermGroup = ({
	group,
	assignedKeySet,
}: {
	group: PermissionEntryGroup;
	assignedKeySet: ReadonlySet<string>;
}) => (
	<Matrix.Group>
		<Matrix.GroupHeader>
			<Matrix.ModuleTitle moduleKey={group.key} />
			<Matrix.GroupCount>{group.permissions.length}</Matrix.GroupCount>
		</Matrix.GroupHeader>
		<Matrix.List>
			{group.permissions.map((perm) => (
				<Matrix.Row key={perm.key} className="@container">
					<Matrix.ReadOnlyLine>
						<Matrix.GrantedState granted={assignedKeySet.has(perm.key)} />
						{/* A narrow column puts the key under the name. */}
						{perm.name === perm.key ? (
							<Matrix.Key className={KEY_WRAP}>{perm.key}</Matrix.Key>
						) : (
							<span className="flex min-w-0 flex-1 flex-col @lg:flex-row @lg:items-center @lg:gap-2.5">
								<span
									className="min-w-0 text-foreground"
									title={perm.description ?? undefined}
								>
									{perm.name}
								</span>
								<Matrix.Key className={`${KEY_WRAP} @lg:ml-auto`}>
									{perm.key}
								</Matrix.Key>
							</span>
						)}
					</Matrix.ReadOnlyLine>
				</Matrix.Row>
			))}
		</Matrix.List>
	</Matrix.Group>
);
