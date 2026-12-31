import {
	IconUserCheck,
	IconUserMinus,
	IconUserPlus,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { AddItemsDrawer, type AddItemsDrawerProps } from './add-items-drawer';
import { ADD_ITEMS_LIMIT } from './add-items-panel';
import { reportSaveFailure } from './report-save-failure';

export const ADD_PEOPLE_LIMIT = ADD_ITEMS_LIMIT;

const PEOPLE_ICONS = {
	add: <IconUserPlus aria-hidden="true" className="size-4" />,
	remove: <IconUserMinus aria-hidden="true" className="size-4" />,
	present: <IconUserCheck aria-hidden="true" className="size-4" />,
};

export type AddPeopleDrawerProps = Pick<
	AddItemsDrawerProps,
	'flow' | 'search' | 'assign' | 'onSessionExpired'
> & {
	roleName: string;
	notFoundReason: string;
};

/** The add-people panel of a role, wired: the staff and organisation role screens give only their data. */
export const AddPeopleDrawer = ({
	roleName,
	notFoundReason,
	...drawer
}: AddPeopleDrawerProps) => {
	const { t } = useTranslation('common');

	return (
		<AddItemsDrawer
			{...drawer}
			kind="add-people"
			vars={{ role: roleName }}
			icons={PEOPLE_ICONS}
			reasons={
				new Map([
					['already_assigned', t('staff-role-add-refused-already-assigned')],
					['not_found', notFoundReason],
					[
						'max_roles_exceeded',
						t('staff-role-add-refused-max-roles-exceeded'),
					],
				])
			}
			savedMessage={(count) =>
				t('staff-role-add-success', { count, role: roleName })
			}
			reportFailure={(error) =>
				reportSaveFailure(error, t('add-people-role-gone'))
			}
		/>
	);
};
