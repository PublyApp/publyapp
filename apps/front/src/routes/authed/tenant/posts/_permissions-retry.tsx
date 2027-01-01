import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { usePermissions } from '~/lib/permissions/use-permissions';

/** When the viewer's rights failed to load, what they may do is unknown: say so and offer a retry instead of hiding the actions in silence. */
export const PermissionsRetry = () => {
	const { t } = useTranslation(['common']);
	const { status, retry } = usePermissions();
	if (status !== 'error') {
		return null;
	}

	return (
		<div
			role="alert"
			className="mb-3 flex items-center gap-3 text-sm text-muted-foreground"
			data-testid="tenant-permissions-retry"
		>
			<span>{t('common:error-loading-data')}</span>
			<Button type="button" variant="outline" onClick={retry}>
				{t('common:retry')}
			</Button>
		</div>
	);
};
