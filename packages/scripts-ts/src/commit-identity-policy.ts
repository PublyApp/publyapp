import type { JsonValue } from './json-value.ts';
import { isRecord } from './json-value.ts';

// The pure rule of the commit identity guard (issue #2811): which e-mails may
// appear as the author, the committer or a `Co-authored-by` of a commit that
// reaches develop. No git, no file system here: the sources of commits are the
// adapters in `check-commit-identities.ts`, the list is data in
// `commit-identity-allow-list.json`.

/** One allow-list entry: an e-mail, or a pattern where `*` matches any text. */
export interface AllowedIdentity {
	match: string;
	reason: string;
}

/** Where in a commit an identity was found. */
export type IdentityField = 'author' | 'committer' | 'co-author';

/** The identities one commit carries. `label` is a short sha, or a placeholder. */
export interface CommitIdentities {
	label: string;
	author: string;
	committer: string;
	coAuthors: readonly string[];
}

/** One identity that is not on the allow-list. */
export interface IdentityViolation {
	label: string;
	field: IdentityField;
	identity: string;
}

/**
 * The e-mail of an identity: the text inside the single `<...>` of
 * `Name <mail>` (also of a `git var` line), else the trimmed text itself, so a
 * bare e-mail works and a malformed value stays visible in the report. An
 * identity with two or more `<...>` is ambiguous and has NO e-mail (`''`), so
 * it is never allowed: `x <x@x> <noreply@anthropic.com>` cannot hide behind
 * the second address.
 */
export const emailOf = (identity: string): string => {
	const bracketed = [...identity.matchAll(/<([^<>]*)>/g)];

	if (bracketed.length > 1) {
		return '';
	}

	return (bracketed[0]?.[1] ?? identity).trim();
};

const escapeRegex = (text: string): string =>
	text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Entry to a case-insensitive whole-e-mail matcher; `*` is the only wildcard. */
const toMatcher = (entry: AllowedIdentity): RegExp =>
	new RegExp(`^${entry.match.split('*').map(escapeRegex).join('.*')}$`, 'i');

/** A predicate on identities (`Name <mail>` or bare e-mail), built once. */
export const buildIsAllowed = (
	entries: readonly AllowedIdentity[],
): ((identity: string) => boolean) => {
	const matchers = entries.map(toMatcher);

	return (identity) => {
		const email = emailOf(identity);

		return email !== '' && matchers.some((matcher) => matcher.test(email));
	};
};

/** Every identity of every commit that the predicate refuses, in commit order. */
export const findViolations = (
	commits: readonly CommitIdentities[],
	isAllowed: (identity: string) => boolean,
): IdentityViolation[] =>
	commits.flatMap((commit) => {
		const found: IdentityViolation[] = [];

		if (!isAllowed(commit.author)) {
			found.push({
				label: commit.label,
				field: 'author',
				identity: commit.author,
			});
		}

		if (!isAllowed(commit.committer)) {
			found.push({
				label: commit.label,
				field: 'committer',
				identity: commit.committer,
			});
		}

		for (const coAuthor of commit.coAuthors) {
			if (!isAllowed(coAuthor)) {
				found.push({
					label: commit.label,
					field: 'co-author',
					identity: coAuthor,
				});
			}
		}

		return found;
	});

/** Decodes the allow-list file; a malformed file throws, never allows. */
export const parseAllowList = (document: JsonValue): AllowedIdentity[] => {
	const allowed = isRecord(document) ? document.allowed : undefined;

	if (!Array.isArray(allowed) || allowed.length === 0) {
		throw new Error('allow-list: "allowed" must be a non-empty array');
	}

	return allowed.map((entry, index) => {
		const match = isRecord(entry) ? entry.match : undefined;
		const reason = isRecord(entry) ? entry.reason : undefined;

		if (
			typeof match !== 'string' ||
			match.trim() === '' ||
			typeof reason !== 'string' ||
			reason.trim() === ''
		) {
			throw new Error(
				`allow-list: entry ${index} needs a non-empty "match" and "reason"`,
			);
		}

		return { match: match.trim(), reason: reason.trim() };
	});
};
