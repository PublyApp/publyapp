import { useTranslation } from 'react-i18next';
import { formatTenantUserAccessLabel } from '~/components/members/member-access-label';
import { formatTenantUserStatusLabel } from '~/components/members/member-status-label';
import { Card } from '~/components/ui/card';

import { DetailItem } from '../_tenant-details-shell';

export const TenantUserInfoCard = ({
	userEmail,
	userIsFullAccess,
	userRoles,
	userStatus,
	userId,
	tenantId,
	avatarUrl,
}: {
	userEmail: string;
	userIsFullAccess: boolean;
	userRoles: string[];
	userStatus: string | null;
	userId: string;
	tenantId: string;
	avatarUrl: string | null;
}) => {
	const { t } = useTranslation('common');

	return (
		<Card className="space-y-4 p-5">
			<div className="grid gap-4 md:grid-cols-2">
				<DetailItem label={t('email')} value={userEmail} />
				<DetailItem
					label={t('role')}
					value={
						userRoles.length > 0
							? userRoles.join(', ')
							: formatTenantUserAccessLabel(userIsFullAccess, t)
					}
				/>
				<DetailItem
					label={t('status')}
					value={formatTenantUserStatusLabel(userStatus, t)}
				/>
				<DetailItem label={t('user-id')} value={userId} />
				{/* W6-GUARDS (tests F7 / users-auth F11): the API's own
				`tenantId` is nullable in the response type, but this route is
				already scoped to a validated tenant via `Route.useParams()` —
				sourcing the display value from the ROUTE removes the fabricated
				'—' placeholder for a required identity field entirely, instead
				of tolerating a null API value. */}
				<DetailItem label={t('tenant-id')} value={tenantId} />
				{/* data-honesty-ignore: avatarUrl is a documented OPTIONAL field — a user with no uploaded avatar has none, this is not fabricated identity data */}
				<DetailItem label={t('avatar-url')} value={avatarUrl ?? '—'} />
			</div>
		</Card>
	);
};
