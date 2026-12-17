/** Backend row status is PascalCase (`Active`/`Suspended`/`GloballySuspended`);
 * the `t()` keys are the honest display labels for those three values only. */
export const formatTenantUserStatusLabel = (
	status: string | null,
	t: (key: string) => string,
): string => {
	const normalized = status?.trim().toLowerCase() ?? '';
	if (normalized === 'active') {
		return t('status-active');
	}
	if (normalized === 'suspended') {
		return t('status-suspended');
	}
	if (
		normalized === 'globallysuspended' ||
		normalized === 'globally_suspended'
	) {
		return t('status-globally-suspended');
	}
	return status ?? t('status-unknown');
};
