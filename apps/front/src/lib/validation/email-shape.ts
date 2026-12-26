import { EMAIL_MAX_LENGTH } from '@org/shared-ts/lib/user-identity-limits';

/** Cheap shape check for typed, pasted and imported addresses: one `@`, a dot in
 * the domain, no space, at most `EMAIL_MAX_LENGTH` characters. The server has the
 * final say. */
export const EMAIL_REGEX = new RegExp(
	`^(?=.{1,${EMAIL_MAX_LENGTH}}$)[^\\s@]+@[^\\s@]+\\.[^\\s@]+$`,
);
