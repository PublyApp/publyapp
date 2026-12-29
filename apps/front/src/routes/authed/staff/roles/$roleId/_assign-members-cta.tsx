import { IconUserPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';

import type { AssignMembers } from './_use-assign-members';

/** « Add members », in the header of the role: the same button on every tab.
 * Not there without the permissions. */
export const AssignMembersCta = ({ assign }: { assign: AssignMembers }) => {
	const { t } = useTranslation('common');

	if (!assign.canAssign) {
		return null;
	}

	return (
		<Button
			type="button"
			size="sm"
			onClick={() => assign.setOpen(true)}
			data-testid="staff-role-add-members"
		>
			<IconUserPlus aria-hidden="true" className="size-4" />
			{t('add-people-title')}
		</Button>
	);
};
