export type PermissionOption = {
	key: string;
	label: string;
	description: string | null;
	/** The viewer may not give it: it stays listed, not choosable unless already on. */
	isUnavailable?: boolean;
};

export type PermissionGroup = {
	moduleKey: string;
	moduleLabel: string;
	options: PermissionOption[];
};

// Used by the catalog-driven matrices (staff tenant roles and the tenant page); the
// staff role detail splits its own, label-sorted groups by line count instead.
// Canonical two-column flow from design 02-standalone-permissions. The three
// content groups lead the left column, while Channels/Approvals/Analytics lead
// the right. Administrative groups then trail the column shown in the design.
const TENANT_PERMISSION_LEFT_COLUMN_FLOW: readonly string[] = [
	'posts',
	'media',
	'calendar',
	'invitations',
	'audit_logs',
	'modules',
];

const TENANT_PERMISSION_RIGHT_COLUMN_FLOW: readonly string[] = [
	'channels',
	'approvals',
	'analytics',
	'members',
	'settings',
	'billing',
	'roles',
];

const TENANT_PERMISSION_CANONICAL_COLUMN_MODULES = new Set([
	...TENANT_PERMISSION_LEFT_COLUMN_FLOW,
	...TENANT_PERMISSION_RIGHT_COLUMN_FLOW,
]);

/** Preserves the design's explicit canonical flow. Unknown/future modules
 * keep their catalog order and append one-by-one to the currently shorter
 * column (left wins ties), keeping growth deterministic and balanced. */
export const buildPermissionGroupColumns = (
	groups: PermissionGroup[],
): readonly [PermissionGroup[], PermissionGroup[]] => {
	const groupByModuleKey = new Map(
		groups.map((group) => [group.moduleKey, group] as const),
	);
	const leftGroups = TENANT_PERMISSION_LEFT_COLUMN_FLOW.flatMap((moduleKey) => {
		const group = groupByModuleKey.get(moduleKey);
		if (group) {
			return [group];
		}
		return [];
	});
	const rightGroups = TENANT_PERMISSION_RIGHT_COLUMN_FLOW.flatMap(
		(moduleKey) => {
			const group = groupByModuleKey.get(moduleKey);
			if (group) {
				return [group];
			}
			return [];
		},
	);

	for (const group of groups) {
		if (TENANT_PERMISSION_CANONICAL_COLUMN_MODULES.has(group.moduleKey)) {
			continue;
		}

		if (leftGroups.length <= rightGroups.length) {
			leftGroups.push(group);
		} else {
			rightGroups.push(group);
		}
	}

	return [leftGroups, rightGroups];
};
