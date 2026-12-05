import { IconCheck } from '@tabler/icons-react';
import { useMemo } from 'react';
import {
	flattenPermissionCatalog,
	formatModuleLabel,
	getPermissionGroupKey,
} from '~/lib/query/staff-permission-format';
import type { StaffPermissionCatalog } from '~/lib/query/staff-roles';

type PermissionEntry = {
	key: string;
	name: string;
	description: string | null;
	groupKey: string;
	groupLabel: string;
};

type PermissionGroup = {
	key: string;
	label: string;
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
			groupLabel: formatModuleLabel(permission.moduleKey),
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
			groupLabel: formatModuleLabel(groupKey),
		});
	}

	return entries;
};

const groupPermissionEntries = (
	entries: PermissionEntry[],
): PermissionGroup[] => {
	const map = new Map<string, PermissionEntry[]>();
	for (const entry of entries) {
		const group = map.get(entry.groupKey) ?? [];
		group.push(entry);
		map.set(entry.groupKey, group);
	}

	const result = Array.from(map.entries()).map(([key, permissions]) => ({
		key,
		label: permissions[0]?.groupLabel ?? key,
		permissions,
	}));

	result.sort((left, right) => left.label.localeCompare(right.label));
	return result;
};

/** Splits the groups into two visual columns of roughly equal line count. */
const splitGroupsInTwoHalves = (groups: PermissionGroup[]) => {
	let totalLines = 0;
	for (const group of groups) {
		totalLines += group.permissions.length + 1;
	}

	const midpoint = Math.ceil(totalLines / 2);
	let accumulated = 0;
	const left: PermissionGroup[] = [];
	const right: PermissionGroup[] = [];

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
		() => groupPermissionEntries(allPermissions),
		[allPermissions],
	);
	const { left: leftGroups, right: rightGroups } =
		splitGroupsInTwoHalves(groups);

	return (
		<div className="publy-perm-matrix">
			<div className="publy-perm-matrix-col">
				{leftGroups.map((group) => (
					<PermGroup
						key={group.key}
						group={group}
						assignedKeySet={assignedKeySet}
					/>
				))}
			</div>
			<div className="publy-perm-matrix-col">
				{rightGroups.map((group) => (
					<PermGroup
						key={group.key}
						group={group}
						assignedKeySet={assignedKeySet}
					/>
				))}
			</div>
		</div>
	);
};

const PermGroup = ({
	group,
	assignedKeySet,
}: {
	group: PermissionGroup;
	assignedKeySet: ReadonlySet<string>;
}) => (
	<div>
		<div className="publy-perm-group-header">
			<span className="text-[13px] font-semibold">{group.label}</span>
			<span className="text-[11px] text-[var(--publy-foreground-subtle)]">
				{group.permissions.length}
			</span>
		</div>
		{group.permissions.map((perm) => {
			const isAssigned = assignedKeySet.has(perm.key);
			return (
				<div key={perm.key} className="publy-perm-row">
					<div
						className={`publy-perm-check ${
							isAssigned ? 'publy-perm-check--granted' : ''
						}`}
					>
						{isAssigned ? <IconCheck className="size-[10px]" /> : null}
					</div>
					<span
						className="publy-perm-key"
						title={perm.description ?? undefined}
					>
						{perm.key}
					</span>
				</div>
			);
		})}
	</div>
);
