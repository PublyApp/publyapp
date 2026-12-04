import { sep } from 'node:path';

/** Converts a filesystem path to its forward-slash (POSIX) form. */
export const toPosixPath = (value: string): string =>
	value.split(sep).join('/');

/** Lexicographic string comparator, for `Array#sort` callbacks. */
export const compareStrings = (left: string, right: string): number => {
	if (left < right) {
		return -1;
	}
	if (left > right) {
		return 1;
	}
	return 0;
};
