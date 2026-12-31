import { toTrimmedOrNull } from './wire-normalizers';

/** Human label of a permission module key: `audit_logs` → `Audit Logs`. */
export const formatModuleLabel = (moduleKey: string): string =>
	moduleKey
		.trim()
		.replace(/[_-]+/g, ' ')
		.replace(/\b\w/g, (value) => value.toUpperCase());

/** Group key of a permission key: the module segment before its first `.` or
 * `:`. `staff:users.read` and `staff.users.read` both group under `staff`. */
export const getPermissionGroupKey = (permissionKey: string): string => {
	let firstSeparator = -1;

	for (const separator of ['.', ':']) {
		const separatorIndex = permissionKey.indexOf(separator);
		if (
			separatorIndex > 0 &&
			(firstSeparator < 0 || separatorIndex < firstSeparator)
		) {
			firstSeparator = separatorIndex;
		}
	}

	if (firstSeparator < 0) {
		return permissionKey;
	}

	return permissionKey.slice(0, firstSeparator);
};

export type FlatPermissionCatalogEntry = {
	moduleKey: string;
	key: string;
	name: string | null;
	description: string | null;
	/** The API said the viewer may not give it (staff catalog only). */
	isUnavailable: boolean;
};

const toCatalogEntry = (
	moduleKey: string,
	permission: unknown,
): FlatPermissionCatalogEntry | null => {
	if (typeof permission !== 'object' || permission === null) {
		return null;
	}

	const record = permission as Record<string, unknown>;
	const key = toTrimmedOrNull(record.key);

	if (!key) {
		return null;
	}

	return {
		moduleKey,
		key,
		name: toTrimmedOrNull(record.name),
		description: toTrimmedOrNull(record.description),
		isUnavailable: record.mayGive === false,
	};
};

const toModuleEntries = (
	rawModuleKey: string,
	permissions: unknown,
): FlatPermissionCatalogEntry[] => {
	const moduleKey = rawModuleKey.trim();

	if (!moduleKey || typeof permissions !== 'object' || permissions === null) {
		return [];
	}

	return Object.values(permissions).flatMap((permission) => {
		const entry = toCatalogEntry(moduleKey, permission);
		return entry ? [entry] : [];
	});
};

/** Flattens a permission catalog (`{ module: { action: { key, name,
 * description } } }`) into normalized entries, dropping malformed modules and
 * permissions. The catalog can come from the staff or tenant scope and is
 * untyped at the wire boundary, hence `unknown`. */
export const flattenPermissionCatalog = (
	catalog: unknown,
): FlatPermissionCatalogEntry[] => {
	if (typeof catalog !== 'object' || catalog === null) {
		return [];
	}

	return Object.entries(catalog).flatMap(([moduleKey, permissions]) =>
		toModuleEntries(moduleKey, permissions),
	);
};
