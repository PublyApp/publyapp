/**
 * #2291 M9: the default system role is seeded with the English strings
 * "Default role" / "Default role with no permissions". The row is real
 * product data, but its copy is product copy — so every surface renders the
 * translated name/description for `isDefault` rows instead of the stored
 * English. Existing organisations are covered with no data migration: the
 * translation happens at render time from `isDefault`, which every tenant
 * role already carries.
 */
type DefaultableRole = {
	name: string;
	description: string | null;
	isDefault: boolean;
	/** The seeded full-access role is named "Owner" (`SystemRoleNames.TenantFullAccess`). */
	isFullAccess?: boolean;
};

type Translate = (key: string) => string;

/*
 * Only the untouched seeded copy is translated. A default role can be
 * renamed (the API PATCHes its name), and its rename must stay visible.
 */
const SEEDED_DEFAULT_ROLE_NAME = 'Default role';
const SEEDED_DEFAULT_ROLE_DESCRIPTION = 'Default role with no permissions';
const SEEDED_OWNER_ROLE_NAME = 'Owner';
const SEEDED_OWNER_ROLE_DESCRIPTION = 'Organization owner with full access';

/** The one place a role's name is rendered: the seeded Default and Owner roles
 * are translated, any other name (a customer's role included) is kept. */
export const displayRoleName = (
	role: Pick<DefaultableRole, 'name' | 'isDefault' | 'isFullAccess'>,
	t: Translate,
): string => {
	if (role.isDefault && role.name === SEEDED_DEFAULT_ROLE_NAME) {
		return t('common:default-role-name');
	}
	if (role.isFullAccess === true && role.name === SEEDED_OWNER_ROLE_NAME) {
		return t('common:owner-chip-label');
	}

	return role.name;
};

export const displayRoleDescription = (
	role: DefaultableRole,
	t: Translate,
): string | null => {
	if (role.isDefault && role.description === SEEDED_DEFAULT_ROLE_DESCRIPTION) {
		return t('common:default-role-description');
	}
	if (
		role.isFullAccess === true &&
		role.name === SEEDED_OWNER_ROLE_NAME &&
		role.description === SEEDED_OWNER_ROLE_DESCRIPTION
	) {
		return t('common:owner-role-description');
	}

	return role.description;
};
