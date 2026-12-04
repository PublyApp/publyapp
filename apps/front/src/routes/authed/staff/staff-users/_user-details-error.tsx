import { IconAlertCircle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { View403 } from '~/components/error-views/View403';
import { classifyRouteFailure } from '~/lib/api-failure/classify-route-failure';

export const StaffUserDetailsError = ({
	error,
	onRetry,
}: {
	error: unknown;
	onRetry: () => void;
}) => {
	const { t } = useTranslation(['staff-users', 'common']);

	const failure = classifyRouteFailure(error);
	if (failure === 'not-found') {
		return (
			<AppErrorView
				icon={<IconAlertCircle aria-hidden="true" className="size-7" />}
				code={t('common:error-404-code')}
				title={t('staff-user-not-found-title')}
				description={t('staff-user-not-found-description')}
				testId="staff-user-details-not-found"
			/>
		);
	}

	if (failure === 'forbidden') {
		return <View403 />;
	}

	return (
		<AppErrorView
			icon={<IconAlertCircle aria-hidden="true" className="size-7" />}
			code={t('common:error-500-code')}
			title={t('unable-to-load-staff-user')}
			description={t('problem-loading-staff-user-details')}
			testId="staff-user-details-error"
			onRetry={onRetry}
		/>
	);
};
