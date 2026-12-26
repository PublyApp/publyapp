import { EMAIL_MAX_LENGTH } from './user-identity-limits';

// Dot-separated parts without the characters the API's mail parser refuses.
const PART = '[^\\s@.,;:<>()\\[\\]\\\\"]+';

const buildEmailPattern = (length: string): RegExp =>
	new RegExp(
		`^(?=.{${length}}$)${PART}(?:\\.${PART})*@${PART}(?:\\.${PART})+$`,
	);

/** Cheap shape check for typed, pasted and imported addresses: one `@`, dot
 * separated parts, a dot in the domain, no space or separator character, at most
 * `EMAIL_MAX_LENGTH` characters. The server has the final say. */
export const EMAIL_REGEX = buildEmailPattern(`1,${EMAIL_MAX_LENGTH}`);

/** The same shape with no length limit, for looking an address up: sign in,
 * reset and verify accept every address the import accepts. */
export const LOOKUP_EMAIL_REGEX = buildEmailPattern('1,');
