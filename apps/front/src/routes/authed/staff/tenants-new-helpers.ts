import { normalizeCsvHeader, parseCsvRows } from '~/lib/csv/parse-csv-rows';
import { buildCsv } from '~/utils/csv';

import { EMAIL_REGEX } from '@org/shared-ts/lib/email-shape';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';
import { slugify } from '@org/shared-ts/utils/string.utils';

const TENANT_CODE_MIN_LENGTH = 3;
const TENANT_CODE_MAX_LENGTH = 40;

// Mirrors CreateTenantAsStaffBodyValidator.CodeFormatRegex on the backend —
// lowercase letters, digits, and single hyphens between segments.
const TENANT_CODE_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const isValidTenantCode = (code: string): boolean => {
	const trimmed = code.trim();

	return (
		trimmed.length >= TENANT_CODE_MIN_LENGTH &&
		trimmed.length <= TENANT_CODE_MAX_LENGTH &&
		TENANT_CODE_REGEX.test(trimmed)
	);
};

/** Keeps only what the code format allows; other scripts and emoji are
 * dropped, never transliterated. The cut never leaves a trailing hyphen. */
export const slugifyTenantCode = (value: string): string =>
	slugify(value)
		.replaceAll(/[^a-z0-9-]/g, '')
		.replaceAll(/-{2,}/g, '-')
		.replace(/^-/, '')
		.slice(0, TENANT_CODE_MAX_LENGTH)
		.replace(/-$/, '');

/** The field while the user types: the same alphabet as the suggestion
 * (accents folded, `œ æ ß ø` spelled out), but a hyphen being typed stays, so
 * `acme-` can be followed by `corp`. */
export const typedTenantCode = (value: string): string =>
	value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replaceAll('œ', 'oe')
		.replaceAll('æ', 'ae')
		.replaceAll('ß', 'ss')
		.replaceAll('ø', 'o')
		// A dead key waiting for its letter leaves a lone mark, never a hyphen.
		.replaceAll(/[\^¨`´~]/g, '')
		.replaceAll(/[^a-z0-9]+/g, '-')
		.replace(/^-/, '')
		.slice(0, TENANT_CODE_MAX_LENGTH);

/** A code never ends with a hyphen: it is dropped when the user leaves the
 * field and in the schema, so what is sent is what was validated. */
export const trimTrailingHyphens = (code: string): string =>
	code.replace(/-+$/, '');

/** The code suggested from a name: always valid, or empty. */
export const suggestTenantCode = (name: string): string => {
	const code = slugifyTenantCode(name);

	return isValidTenantCode(code) ? code : '';
};

export type ImportedMemberRole = 'owner' | 'member';

export type CsvParsedRow = Record<string, string>;

export type ImportedMember = {
	email: string;
	role: ImportedMemberRole;
};

export type MemberImportOutcome = {
	detectedCount: number;
	valid: ImportedMember[];
	invalidCount: number;
	unknownRoleCount: number;
	duplicateCount: number;
};

/** CSV → row records keyed by lowercased header. Data rows that are entirely
 * blank are dropped. */
export const parseCsv = (text: string): CsvParsedRow[] => {
	const rows = parseCsvRows(text);
	if (rows.length === 0) {
		return [];
	}

	const [headerRow, ...dataRows] = rows;
	const headers = headerRow!.map(normalizeCsvHeader);

	const records: CsvParsedRow[] = [];
	for (const row of dataRows) {
		if (!row.some((cell) => cell.trim().length > 0)) {
			continue;
		}
		const record: CsvParsedRow = {};
		for (const [index, header] of headers.entries()) {
			record[header] = (row[index] ?? '').trim();
		}
		records.push(record);
	}
	return records;
};

const OWNER_WORDS = new Set([
	'admin',
	'administrator',
	'administrateur',
	'owner',
	'proprietaire',
]);
const MEMBER_WORDS = new Set(['', 'member', 'membre', 'user', 'utilisateur']);

const plainWord = (value: string): string =>
	value
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');

/** The role a file word stands for, or `null` when it is none we know. */
export const mapImportedRoleToTenantRole = (
	rawRole: string | undefined | null,
): ImportedMemberRole | null => {
	const word = plainWord(rawRole ?? '');
	if (OWNER_WORDS.has(word)) {
		return 'owner';
	}

	return MEMBER_WORDS.has(word) ? 'member' : null;
};

/** Dedupes parsed rows against each other and against `existingEmails`
 * (owners + manual members already entered) and leaves out malformed emails
 * and roles it does not know; each kind is counted so the screen can say it. */
export const buildMemberImportOutcome = ({
	rows,
	existingEmails,
}: {
	rows: CsvParsedRow[];
	existingEmails: string[];
}): MemberImportOutcome => {
	const seen = new Set<string>();
	for (const email of existingEmails) {
		const trimmed = email.trim().toLowerCase();
		if (trimmed) {
			seen.add(trimmed);
		}
	}

	let invalidCount = 0;
	let unknownRoleCount = 0;
	let duplicateCount = 0;
	const valid: ImportedMember[] = [];

	for (const row of rows) {
		const email = (row.email ?? '').trim();
		const normalizedEmail = email.toLowerCase();

		if (!EMAIL_REGEX.test(email)) {
			invalidCount += 1;
			continue;
		}

		const role = mapImportedRoleToTenantRole(row.role ?? row.roles);
		if (role === null) {
			unknownRoleCount += 1;
			continue;
		}

		if (seen.has(normalizedEmail)) {
			duplicateCount += 1;
			continue;
		}

		seen.add(normalizedEmail);
		valid.push({
			email,
			role,
		});
	}

	return {
		detectedCount: rows.length,
		valid,
		invalidCount,
		unknownRoleCount,
		duplicateCount,
	};
};

export const buildTenantMemberCsvTemplate = (
	language: SupportedLanguage,
): string =>
	`${buildCsv(
		[
			['email', 'role'],
			['user@example.com', 'member'],
		],
		language,
	)}\r\n`;

/** Merges owners (always Admin) + parsed CSV/Excel members + manual member
 * slots into the `initialUsers` submit payload, owners first, deduped
 * case-insensitively across all three sources. */
export const mergeInitialUsers = ({
	owners,
	parsedMembers,
	manualMembers,
}: {
	owners: Array<{ email: string }>;
	parsedMembers: ImportedMember[];
	manualMembers: ImportedMember[];
}): ImportedMember[] => {
	const seen = new Set<string>();
	const merged: ImportedMember[] = [];

	const pushUnique = (email: string, role: ImportedMemberRole) => {
		const trimmed = email.trim();
		if (!trimmed) {
			return;
		}

		const key = trimmed.toLowerCase();
		if (seen.has(key)) {
			return;
		}

		seen.add(key);
		merged.push({ email: trimmed, role });
	};

	for (const owner of owners) {
		pushUnique(owner.email, 'owner');
	}
	for (const member of parsedMembers) {
		pushUnique(member.email, member.role);
	}
	for (const member of manualMembers) {
		pushUnique(member.email, member.role);
	}

	return merged;
};
