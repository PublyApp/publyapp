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

/** One person as a row of the add panel. */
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

/** The rows of one answer; same-name people get their e-mail start, so chips tell them apart. */
export const toPersonItems = (
	people: PersonRow[],
	holders: ReadonlySet<string>,
): AddPanelItem[] => {
	const items = people.map((person) =>
		toPersonItem(person, holders.has(person.id)),
	);
	return items.map((item) => {
		const handle = item.detail?.split('@')[0];
		const twin = items.some(
			(other) => other !== item && other.name === item.name,
		);
		if (twin && handle) {
			return { ...item, name: `${item.name} (${handle})` };
		}
		return item;
	});
};
