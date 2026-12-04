import { IconAlertCircle, IconSearchOff } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { View403 } from '~/components/error-views/View403';
import { LoadingSpinner } from '~/components/ui/loading-spinner';
import { classifyRouteFailure } from '~/lib/api-failure/classify-route-failure';
import { isProblemStatus } from '~/lib/api-failure/problem-status';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

export const RoleDetailsLoading = () => {
	const { t } = useTranslation('common');

	return (
		<div
			className="mx-auto flex min-h-[50vh] w-full max-w-5xl items-center justify-center px-4 py-12"
			data-testid="staff-role-users-loading"
		>
			<div className="flex items-center gap-3 text-sm text-muted-foreground">
				<LoadingSpinner />
				<span>{t('loading-staff-role')}</span>
			</div>
		</div>
	);
};

export const MissingRoleView = () => {
	const { t } = useTranslation('common');

	return (
		<AppErrorView
			icon={<IconSearchOff aria-hidden="true" className="size-7" />}
			code={t('error-404-code')}
			title={t('staff-role-not-found')}
			description={t('staff-role-not-found-description')}
			testId="staff-role-users-not-found"
		/>
	);
};

export const RoleDetailsError = ({
	error,
	onRetry,
}: {
	error: unknown;
	onRetry: () => void;
}) => {
	const { t } = useTranslation('common');

	const failure = classifyRouteFailure(error);
	if (failure === 'not-found') {
		return <MissingRoleView />;
	}

	if (failure === 'forbidden') {
		return <View403 />;
	}

	return (
		<AppErrorView
			icon={<IconAlertCircle aria-hidden="true" className="size-7" />}
			code={t('error-500-code')}
			title={t('unable-to-load-staff-role')}
			description={t('problem-loading-staff-role-details')}
			testId="staff-role-users-error"
			onRetry={onRetry}
		/>
	);
};

/** The 403 explanation shown in place of the list's generic load error. */
export const RoleUsersErrorContent = ({ error }: { error: unknown }) => {
	const { t } = useTranslation('common');

	if (error === null || !isProblemStatus(toApiFailure(error), 403)) {
		return null;
	}

	return (
		<p className="text-sm text-muted-foreground">
			{t('no-permission-to-view-assigned-users')}
		</p>
	);
};
