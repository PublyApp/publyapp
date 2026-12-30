import {
	IconUserCheck,
	IconUserMinus,
	IconUserPlus,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import {
	ADD_ITEMS_LIMIT,
	AddItemsDrawer,
	type AddItemsDrawerProps,
	reportSaveFailure,
} from './add-items-drawer';
import type { AddItemsWords } from './add-items-panel';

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
	const role = { role: roleName };
	const words: AddItemsWords = {
		title: t('add-people-title'),
		description: t('add-people-description', role),
		searchLabel: t('add-people-search-label'),
		searchPlaceholder: t('add-people-search-placeholder'),
		loading: t('add-people-loading'),
		empty: t('add-people-empty'),
		noResult: t('add-people-no-result'),
		removeLabel: (name) => t('add-people-remove', { name }),
		announce: (count) => t('add-people-chosen', { count }),
		itemLabel: (item) =>
			t(item.present ? 'add-people-row-present' : 'add-people-row', {
				name: item.name,
				detail: item.detail ?? '',
				...role,
			}),
		caption: (shown, total) =>
			shown >= total
				? t('add-people-all', { count: total })
				: t('add-people-caption', { count: shown, total }),
		resultsCaption: (count) => t('add-people-found', { count }),
		moreHint: (count) => t('add-people-more', { count }),
		partlyRefused: (added, refused) =>
			t('add-people-partly-refused', { added, refused }),
		addLabel: (count) => t('add-people-add', { count }),
		confirmTitle: (count) => t('add-people-confirm-title', { count, ...role }),
		confirmDescription: (count) =>
			t('add-people-confirm-description', { count }),
		confirmLabel: (count) => t('add-people-confirm', { count }),
		failedSome: (count) => t('add-people-save-failed-some', { count }),
		leaveDescription: (count) => t('add-people-leave-description', { count }),
	};

	return (
		<AddItemsDrawer
			{...drawer}
			words={words}
			icons={PEOPLE_ICONS}
			limit={ADD_PEOPLE_LIMIT}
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
			savedMessage={(count) => t('staff-role-add-success', { count, ...role })}
			reportFailure={(error) =>
				reportSaveFailure(error, t('add-people-role-gone'))
			}
		/>
	);
};
