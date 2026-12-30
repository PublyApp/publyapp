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

export const toPersonItem = (
	person: PersonRow,
	present: boolean,
	/** Said after the e-mail, e.g. « Suspended ». */
	note?: string,
): AddPanelItem => {
	const name = getUserDisplayName(person);
	return {
		id: person.id,
		name,
		detail:
			[person.email === name ? undefined : person.email, note]
				.filter(Boolean)
				.join(' · ') || undefined,
		present,
		picture: (
			<PersonAvatar name={name} avatarUrl={person.avatarUrl} size="sm" />
		),
	};
};
