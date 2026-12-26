import { EMAIL_MAX_LENGTH } from '@org/shared-ts/lib/user-identity-limits';

// Dot-separated parts without the characters the API's mail parser refuses.
const PART = '[^\\s@.,;:<>()\\[\\]\\\\"]+';

/** Cheap shape check for typed, pasted and imported addresses: one `@`, dot
 * separated parts, a dot in the domain, no space or separator character, at most
 * `EMAIL_MAX_LENGTH` characters. The server has the final say. */
export const EMAIL_REGEX = new RegExp(
	`^(?=.{1,${EMAIL_MAX_LENGTH}}$)${PART}(?:\\.${PART})*@${PART}(?:\\.${PART})+$`,
);
