const STATUS_ACTIVE = 'active';
const STATUS_SUSPENDED = 'suspended';

/** The API is explicit for ACTIVE/SUSPENDED transitions only; any other status
 * offers no suspend/reactivate. */
export const getNormalizedTenantUserStatus = (
	value: string | null | undefined,
): string => value?.trim().toLowerCase() ?? '';

export const getMembershipActionLabel = (
	status: string,
): 'suspend' | 'reactivate' | null => {
	if (status === STATUS_ACTIVE) {
		return 'suspend';
	}

	if (status === STATUS_SUSPENDED) {
		return 'reactivate';
	}

	return null;
};
