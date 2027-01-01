import type { ReactNode } from 'react';
import { View403 } from '~/components/error-views/View403';

import { StaffRightsPending } from './staff-rights-pending';
import { useStaffRights } from './use-staff-rights';

/** A page opened by its address shows « no access » instead of a form the viewer may not submit; a spinner while the rights load, a retry if they failed to load. */
export const RequireStaffPermission = ({
	permission,
	children,
}: {
	permission: string;
	children: ReactNode;
}) => {
	const rights = useStaffRights();
	if (!rights.isReady) {
		return <StaffRightsPending rights={rights} />;
	}
	if (!rights.can(permission)) {
		return <View403 embedded />;
	}

	return children;
};
