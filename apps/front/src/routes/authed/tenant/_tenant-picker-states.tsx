import {
	IconAlertCircle,
	IconBuildingOff,
	IconLoader2,
} from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { ErrorStateSurface } from '~/components/ui/state-surface';
import { useLogout } from '~/lib/hooks/use-logout';

export const TenantPortalLoadingState = () => {
	const { t } = useTranslation('common');

	return (
		<div
			className="flex justify-center py-12"
			data-testid="tenant-portal-loading"
		>
			<IconLoader2
				aria-hidden="true"
				className="size-8 animate-spin text-muted-foreground"
			/>
			<span className="sr-only">{t('common-loading')}</span>
		</div>
	);
};

export const TenantPortalErrorState = ({
	query,
}: {
	query: Pick<UseQueryResult, 'refetch'>;
}) => {
	const { t } = useTranslation('common');
	const { logout, isLoggingOut } = useLogout();

	return (
		<ErrorStateSurface
			scale="inline"
			tone="danger"
			icon={IconAlertCircle}
			title={t('failed-to-load-organizations')}
			testId="tenant-portal-error"
			actions={
				<>
					<Button
						variant="default"
						type="button"
						onClick={() => void query.refetch()}
					>
						{t('retry')}
					</Button>
					<Button
						variant="ghost"
						type="button"
						loading={isLoggingOut}
						onClick={() => logout()}
						className="text-muted-foreground"
						data-testid="tenant-portal-error-logout-button"
					>
						{t('log-out')}
					</Button>
				</>
			}
		/>
	);
};

/**
 * #258: two different situations land on this surface and must not read the
 * same. A user who was never invited anywhere gets the neutral "no
 * organizations found" message; a user whose every organization was deleted
 * by staff gets an explicit deletion notice plus the portal's real exit
 * action — a blocking situation shows its cause in plain words (owner
 * product rule). There is no platform support address to link to, so the
 * actionable next step is signing out (same affordance as the picker view).
 * The branch signal is `hasDeletedTenants` from the picker response.
 */
export const TenantPortalEmptyState = ({
	hasDeletedTenants = false,
}: {
	hasDeletedTenants?: boolean;
}) => {
	const { t } = useTranslation('common');
	const { logout, isLoggingOut } = useLogout();

	if (hasDeletedTenants) {
		return (
			<ErrorStateSurface
				scale="inline"
				tone="danger"
				role="status"
				icon={IconBuildingOff}
				title={t('all-organizations-deleted-title')}
				description={t('all-organizations-deleted-description')}
				actions={
					<Button
						variant="outline"
						loading={isLoggingOut}
						onClick={() => logout()}
						data-testid="tenant-portal-logout-button"
					>
						{t('log-out')}
					</Button>
				}
				testId="tenant-portal-empty"
			/>
		);
	}

	return (
		<ErrorStateSurface
			scale="inline"
			tone="neutral"
			role="status"
			icon={IconBuildingOff}
			title={t('no-organizations-found')}
			testId="tenant-portal-empty"
		/>
	);
};
