import { IconAlertCircle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { View403 } from '~/components/error-views/View403';
import { View404 } from '~/components/error-views/View404';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { getFailureStatus } from './_api-problem-status';

type SurfaceValidationErrorProps = {
	error: unknown;
	onRetry: () => void;
};

export const SurfaceValidationError = ({
	error,
	onRetry,
}: SurfaceValidationErrorProps) => {
	const { t } = useTranslation('common');
	const status = getFailureStatus(error);

	if (shouldLogoutForFailure(error)) {
		return <LogoutRedirect />;
	}
	if (status === 403) {
		return <View403 />;
	}
	if (status === 404) {
		return <View404 />;
	}
	return (
		<AppErrorView
			icon={<IconAlertCircle aria-hidden="true" className="size-7" />}
			code={t('error-500-code')}
			title={t('error-500-title')}
			description={t('error-500-description')}
			onRetry={onRetry}
		/>
	);
};
