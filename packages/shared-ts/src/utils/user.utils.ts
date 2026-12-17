import get from 'lodash/get';
import isString from 'lodash/isString';
import trim from 'lodash/trim';

export type UserDisplayNameSource = {
	firstName?: string | null;
	lastName?: string | null;
	email?: string | null;
};

/**
 * get user full name
 */
export const getUserFullName = (person: unknown): string => {
	const getLastName = get(person, 'lastName', '');
	const getFirstName = get(person, 'firstName', '');

	const lastName = trim(!isString(getLastName) ? '' : getLastName);
	const firstName = trim(!isString(getFirstName) ? '' : getFirstName);
	const name = trim(`${firstName} ${lastName}`);
	return name;
};

/**
 * Display identity of a person: their full name when present, else their
 * e-mail, else the caller's fallback (a raw id, a translated placeholder…).
 */
export const getUserDisplayName = (
	person: UserDisplayNameSource,
	fallback = '',
): string => getUserFullName(person) || person.email || fallback;
