/** Access is binary: either the tenant's full-access role or not. The role
 * names themselves live on the row, so this only names the distinction. */
export const formatTenantUserAccessLabel = (
	isFullAccess: boolean,
	t: (key: string) => string,
): string => (isFullAccess ? t('full-access') : t('standard-access'));
