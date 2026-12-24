import { translatePermissionModuleLabel } from '~/lib/permissions/permission-module-label';
import {
	type FlatPermissionCatalogEntry,
	flattenPermissionCatalog,
} from '~/lib/query/staff-permission-format';

export type StaffPermissionOption = {
	value: string;
	label: string;
	description?: string;
};

type Translate = (key: string) => string;

const buildPermissionDescription = (
	{ moduleKey, name, description }: FlatPermissionCatalogEntry,
	t: Translate,
): string => {
	const segments = [translatePermissionModuleLabel(moduleKey, t)];

	if (name) {
		segments.push(name);
	}

	if (description) {
		segments.push(description);
	}

	return segments.join(' • ');
};

// Extracted from the create-form route so the route file stays
// component-only for Fast Refresh (react-doctor `only-export-components`).
export const buildStaffPermissionOptions = (
	catalog: unknown,
	t: Translate,
): StaffPermissionOption[] => {
	const options = flattenPermissionCatalog(catalog).map((permission) => ({
		value: permission.key,
		label: permission.key,
		description: buildPermissionDescription(permission, t),
	}));

	return [...options].sort((left, right) =>
		left.label.localeCompare(right.label),
	);
};
