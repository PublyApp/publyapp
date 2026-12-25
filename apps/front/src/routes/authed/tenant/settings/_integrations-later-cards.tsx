import { IconApi, IconGridDots } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { StateSurface } from '~/components/ui/state-surface';

import { ReadOnlyBadge } from '../_workspace-page-parts';

/** The two blocks of the Integrations page whose feature does not exist yet. */
export const LaterCards = () => {
	const { t } = useTranslation(['settings', 'common']);

	return (
		<>
			<Card>
				<CardHeader>
					<CardTitle>{t('common:available-integrations')}</CardTitle>
					<ReadOnlyBadge />
				</CardHeader>
				<CardContent>
					<StateSurface
						icon={IconGridDots}
						title={t('available-integrations-coming-later-title')}
						description={t('available-integrations-coming-later-description')}
						testId="tenant-settings-available-integrations-empty"
					/>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>{t('common:api-access')}</CardTitle>
					<ReadOnlyBadge />
				</CardHeader>
				<CardContent>
					<StateSurface
						icon={IconApi}
						title={t('api-access-coming-later-title')}
						description={t('api-access-coming-later-description')}
						testId="tenant-settings-api-access-empty"
					/>
				</CardContent>
			</Card>
		</>
	);
};
