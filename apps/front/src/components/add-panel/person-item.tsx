import type { AddPanelItem } from '@radandevist/radan-ui/add-panel';
import { PersonAvatar } from '~/components/ui/person-avatar';

import { getUserDisplayName } from '@org/shared-ts/utils/user.utils';

type PersonRow = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	avatarUrl: string | null;
};

/** One person as a row of the add panel. Built once per answer of the search:
 * the panel keeps these objects, so a keystroke renders no row. */
export const toPersonItem = (
	person: PersonRow,
	present: boolean,
): AddPanelItem => {
	const name = getUserDisplayName(person);
	return {
		id: person.id,
		name,
		detail: person.email === name ? undefined : person.email,
		present,
		picture: (
			<PersonAvatar name={name} avatarUrl={person.avatarUrl} size="sm" />
		),
	};
};
