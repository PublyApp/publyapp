import { Badge } from '@radandevist/radan-ui/badge';
import {
	formatTenantUserStatusLabel,
	tenantUserStatusTone,
} from '~/lib/tenant-user-status';

/** The translated user status pill. Its column is 180 px wide: "Suspendu globalement" needs 150 px plus the cell padding. */
export const MemberStatusPill = ({
	status,
	t,
}: {
	status: string | null;
	t: (key: string) => string;
}) => (
	<Badge tone={tenantUserStatusTone(status)}>
		{formatTenantUserStatusLabel(status, t)}
	</Badge>
);
