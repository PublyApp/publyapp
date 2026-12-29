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

/** The rows of one answer. Two people who share a name get the start of their
 * e-mail after it, so a chip (which shows the name only) tells them apart. */
export const toPersonItems = (
	people: PersonRow[],
	holders: ReadonlySet<string>,
): AddPanelItem[] => {
	const items = people.map((person) =>
		toPersonItem(person, holders.has(person.id)),
	);
	const seen = new Map<string, number>();
	for (const item of items) {
		seen.set(item.name, (seen.get(item.name) ?? 0) + 1);
	}
	return items.map((item) => {
		const handle = item.detail?.split('@')[0];
		if ((seen.get(item.name) ?? 0) > 1 && handle) {
			return { ...item, name: `${item.name} (${handle})` };
		}
		return item;
	});
};
