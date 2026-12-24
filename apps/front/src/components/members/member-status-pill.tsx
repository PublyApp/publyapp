import { StatusPill } from '~/components/ui/product-page';
import {
	formatTenantUserStatusLabel,
	tenantUserStatusTone,
} from '~/lib/tenant-user-status';

/** The translated user status pill. */
export const MemberStatusPill = ({
	status,
	t,
}: {
	status: string | null;
	t: (key: string) => string;
}) => (
	<StatusPill tone={tenantUserStatusTone(status)}>
		{formatTenantUserStatusLabel(status, t)}
	</StatusPill>
);
