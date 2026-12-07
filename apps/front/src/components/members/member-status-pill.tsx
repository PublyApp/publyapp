import { StatusPill } from '~/components/ui/product-page';
import { statusPillTone } from '~/components/ui/status-tone';

import { formatTenantUserStatusLabel } from './member-status-label';

/** The translated user status pill. */
export const MemberStatusPill = ({
	status,
	t,
}: {
	status: string | null;
	t: (key: string) => string;
}) => (
	<StatusPill tone={statusPillTone(status)}>
		{formatTenantUserStatusLabel(status, t)}
	</StatusPill>
);
