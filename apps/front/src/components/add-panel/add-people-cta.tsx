import { IconUserPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';

import type { AddPeopleFlow } from './use-add-people-flow';

export const AddPeopleCta = ({
	flow,
	testId,
}: {
	flow: AddPeopleFlow;
	testId: string;
}) => {
	const { t } = useTranslation('common');

	if (!flow.canAssign) {
		return null;
	}

	return (
		<Button
			type="button"
			size="sm"
			onClick={() => flow.setOpen(true)}
			data-testid={testId}
		>
			<IconUserPlus aria-hidden="true" className="size-4" />
			{t('add-people-title')}
		</Button>
	);
};
