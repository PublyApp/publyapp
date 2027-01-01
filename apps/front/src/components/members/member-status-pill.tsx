import { Badge } from '@radandevist/radan-ui/badge';
import {
	formatTenantUserStatusLabel,
	tenantUserStatusTone,
} from '~/lib/tenant-user-status';

/**
 * The translated user status pill. `max-w-none`: the status column of the members table is narrower than "Suspendu
 * globalement", and the pill spills out of it as it always did; the library cuts a badge at its parent's width.
 */
export const MemberStatusPill = ({
	status,
	t,
}: {
	status: string | null;
	t: (key: string) => string;
}) => (
	<Badge tone={tenantUserStatusTone(status)} className="max-w-none">
		{formatTenantUserStatusLabel(status, t)}
	</Badge>
);
