import type { ReactNode } from 'react';
import { View403 } from '~/components/error-views/View403';

import { useStaffRights } from './use-staff-rights';

/** A page opened by its address shows « no access » instead of a form the viewer may not submit. Open while the rights load (the loader warms them). */
export const RequireStaffPermission = ({
	permission,
	children,
}: {
	permission: string;
	children: ReactNode;
}) => {
	const rights = useStaffRights();

	if (rights.isReady && !rights.can(permission)) {
		return <View403 embedded />;
	}

	return children;
};
