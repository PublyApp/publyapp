import {
	type FlatPermissionCatalogEntry,
	flattenPermissionCatalog,
	formatModuleLabel,
} from '~/lib/query/staff-permission-format';

export type StaffPermissionOption = {
	value: string;
	label: string;
	description?: string;
};

const buildPermissionDescription = ({
	moduleKey,
	name,
	description,
}: FlatPermissionCatalogEntry): string => {
	const segments = [formatModuleLabel(moduleKey)];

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
): StaffPermissionOption[] => {
	const options = flattenPermissionCatalog(catalog).map((permission) => ({
		value: permission.key,
		label: permission.key,
		description: buildPermissionDescription(permission),
	}));

	return [...options].sort((left, right) =>
		left.label.localeCompare(right.label),
	);
};
