import { useState, type ReactNode } from 'react';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';

import { KnownRolesContext } from './_use-invite-role-source';

/** One « roles seen » map for every role picker under it (the shared one and
 * each row's), so a row added later names a role found in another picker. */
export const KnownRolesProvider = ({ children }: { children: ReactNode }) => {
	const [known] = useState(() => new Map<string, StaffTenantRoleRow>());

	return (
		<KnownRolesContext.Provider value={known}>
			{children}
		</KnownRolesContext.Provider>
	);
};
