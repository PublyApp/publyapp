import { formatModuleLabel } from '~/lib/query/staff-permission-format';

type Translate = (key: string) => string;

/** i18n key of a module label: `audit_logs` → `permission-module-audit-logs`. */
export const permissionModuleLabelKey = (moduleKey: string): string =>
	`permission-module-${moduleKey.trim().toLowerCase().replace(/[_-]+/g, '-')}`;

/** Translated module label, falling back to `formatModuleLabel` for an
 * unknown module. */
export const translatePermissionModuleLabel = (
	moduleKey: string,
	t: Translate,
): string => {
	const key = permissionModuleLabelKey(moduleKey);
	const label = t(key);
	return label === key ? formatModuleLabel(moduleKey) : label;
};

/** Orders modules by their displayed label, so a French screen sorts in
 * French. */
export const comparePermissionModuleLabels = (
	left: string,
	right: string,
	t: Translate,
): number =>
	translatePermissionModuleLabel(left, t).localeCompare(
		translatePermissionModuleLabel(right, t),
	);
