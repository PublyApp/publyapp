import { IconUserPlus } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';

import type { AddPeopleFlow } from './use-add-people-flow';

/** The button that opens an add panel: « Add members » unless the screen adds something else. */
export const AddPeopleCta = ({
	flow,
	testId,
	label,
	icon,
}: {
	flow: AddPeopleFlow;
	testId: string;
	label?: string;
	icon?: ReactNode;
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
			{icon ?? <IconUserPlus aria-hidden="true" className="size-4" />}
			{label ?? t('add-people-title')}
		</Button>
	);
};
