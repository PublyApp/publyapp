import { describe, expect, test } from 'vitest';
import enResource from '~/i18n/locales/en';
import frResource from '~/i18n/locales/fr';

import {
	buildMemberImportOutcome,
	buildTenantMemberCsvTemplate,
	isValidTenantCode,
	mapImportedRoleToTenantRole,
	mergeInitialUsers,
	parseCsv,
	slugifyTenantCode,
	suggestTenantCode,
	typedTenantCode,
} from './tenants-new-helpers';

describe('isValidTenantCode', () => {
	test('accepts lowercase hyphenated slugs within the length bounds', () => {
		expect(isValidTenantCode('acme')).toBe(true);
		expect(isValidTenantCode('acme-corp')).toBe(true);
		expect(isValidTenantCode('acme-corp-2')).toBe(true);
	});

	test('rejects uppercase input rather than normalizing it', () => {
		expect(isValidTenantCode('Acme')).toBe(false);
		expect(isValidTenantCode('ACME-CORP')).toBe(false);
	});

	test('rejects codes shorter than 3 or longer than 40 characters', () => {
		expect(isValidTenantCode('ab')).toBe(false);
		expect(isValidTenantCode('a'.repeat(41))).toBe(false);
		expect(isValidTenantCode('a'.repeat(40))).toBe(true);
	});

	test('rejects leading, trailing, or doubled hyphens', () => {
		expect(isValidTenantCode('-acme')).toBe(false);
		expect(isValidTenantCode('acme-')).toBe(false);
		expect(isValidTenantCode('acme--corp')).toBe(false);
	});

	test('rejects non-alphanumeric characters', () => {
		expect(isValidTenantCode('acme_corp')).toBe(false);
		expect(isValidTenantCode('acme corp')).toBe(false);
		expect(isValidTenantCode('acme.corp')).toBe(false);
	});
});

describe('slugifyTenantCode', () => {
	test('transliterates accented Latin letters instead of dropping them', () => {
		expect(slugifyTenantCode('Maison Lumière')).toBe('maison-lumiere');
		expect(slugifyTenantCode('Café Crème')).toBe('cafe-creme');
	});

	test('transliterates ligatures', () => {
		expect(slugifyTenantCode('Œuvre & Cie')).toBe('oeuvre-cie');
	});

	test('transliterates a name made only of accented letters', () => {
		expect(slugifyTenantCode('ÉÈÊË ÀÂÇ ÔÙÛÜ ÎÏ')).toBe('eeee-aac-ouuu-ii');
	});
});

describe('mapImportedRoleToTenantRole', () => {
	test('maps admin and owner (any case) to Admin', () => {
		expect(mapImportedRoleToTenantRole('admin')).toBe('owner');
		expect(mapImportedRoleToTenantRole('Admin')).toBe('owner');
		expect(mapImportedRoleToTenantRole('OWNER')).toBe('owner');
		expect(mapImportedRoleToTenantRole('owner')).toBe('owner');
	});

	test('maps user, member, empty and French words to member', () => {
		expect(mapImportedRoleToTenantRole('user')).toBe('member');
		expect(mapImportedRoleToTenantRole('Member')).toBe('member');
		expect(mapImportedRoleToTenantRole('')).toBe('member');
		expect(mapImportedRoleToTenantRole(undefined)).toBe('member');
		expect(mapImportedRoleToTenantRole(null)).toBe('member');
		expect(mapImportedRoleToTenantRole('Utilisateur')).toBe('member');
		expect(mapImportedRoleToTenantRole('Propriétaire')).toBe('owner');
	});

	test('says null for a word it does not know, never member', () => {
		expect(mapImportedRoleToTenantRole('editor')).toBeNull();
	});
});

describe('parseCsv', () => {
	test('parses a simple comma-separated file with a header row', () => {
		const rows = parseCsv(
			'email,role\nuser1@example.com,admin\nuser2@example.com,user\n',
		);

		expect(rows).toEqual([
			{ email: 'user1@example.com', role: 'admin' },
			{ email: 'user2@example.com', role: 'user' },
		]);
	});

	test('handles CRLF line endings', () => {
		const rows = parseCsv('email,role\r\nuser1@example.com,admin\r\n');

		expect(rows).toEqual([{ email: 'user1@example.com', role: 'admin' }]);
	});

	test('supports quoted fields with embedded commas and escaped quotes', () => {
		const rows = parseCsv(
			'email,role\n"user1@example.com","admin, ""primary"""\n',
		);

		expect(rows).toEqual([
			{ email: 'user1@example.com', role: 'admin, "primary"' },
		]);
	});

	test('lowercases header names so column matching is case-insensitive', () => {
		const rows = parseCsv('Email,Role\nuser1@example.com,admin\n');

		expect(rows).toEqual([{ email: 'user1@example.com', role: 'admin' }]);
	});

	test('skips fully blank rows', () => {
		const rows = parseCsv('email,role\nuser1@example.com,admin\n\n\n');

		expect(rows).toEqual([{ email: 'user1@example.com', role: 'admin' }]);
	});

	test('returns an empty array for an empty file', () => {
		expect(parseCsv('')).toEqual([]);
	});
});

describe('buildMemberImportOutcome', () => {
	test('marks rows with invalid email addresses as invalid and excludes them from valid', () => {
		const outcome = buildMemberImportOutcome({
			rows: [
				{ email: 'not-an-email', role: 'user' },
				{ email: 'ok@example.com', role: 'admin' },
			],
			existingEmails: [],
		});

		expect(outcome.detectedCount).toBe(2);
		expect(outcome.invalidCount).toBe(1);
		expect(outcome.valid).toEqual([{ email: 'ok@example.com', role: 'owner' }]);
	});

	test('dedupes rows against existing owner/manual emails case-insensitively', () => {
		const outcome = buildMemberImportOutcome({
			rows: [
				{ email: 'Owner@Example.com', role: 'user' },
				{ email: 'new@example.com', role: 'user' },
			],
			existingEmails: ['owner@example.com'],
		});

		expect(outcome.detectedCount).toBe(2);
		expect(outcome.duplicateCount).toBe(1);
		expect(outcome.valid).toEqual([
			{ email: 'new@example.com', role: 'member' },
		]);
	});

	test('dedupes repeated emails within the parsed rows themselves', () => {
		const outcome = buildMemberImportOutcome({
			rows: [
				{ email: 'dup@example.com', role: 'user' },
				{ email: 'DUP@example.com', role: 'admin' },
			],
			existingEmails: [],
		});

		expect(outcome.detectedCount).toBe(2);
		expect(outcome.duplicateCount).toBe(1);
		expect(outcome.valid).toEqual([
			{ email: 'dup@example.com', role: 'member' },
		]);
	});

	test('returns zeroed counts for an empty row set', () => {
		expect(buildMemberImportOutcome({ rows: [], existingEmails: [] })).toEqual({
			detectedCount: 0,
			invalidCount: 0,
			unknownRoleCount: 0,
			duplicateCount: 0,
			valid: [],
		});
	});
});

describe('buildTenantMemberCsvTemplate', () => {
	test('generates a header plus one example row', () => {
		expect(buildTenantMemberCsvTemplate('en')).toBe(
			'email,role\r\nuser@example.com,member\r\n',
		);
	});

	test('follows the language: semicolons in French, read back by our parser', () => {
		const template = buildTenantMemberCsvTemplate('fr');

		expect(template).toBe('email;role\r\nuser@example.com;member\r\n');
		expect(parseCsv(template)).toEqual(
			parseCsv(buildTenantMemberCsvTemplate('en')),
		);
	});
});

describe('mergeInitialUsers', () => {
	test('orders owners first, then parsed members, then manual members', () => {
		const merged = mergeInitialUsers({
			owners: [{ email: 'owner@example.com' }],
			parsedMembers: [{ email: 'csv@example.com', role: 'member' }],
			manualMembers: [{ email: 'manual@example.com', role: 'owner' }],
		});

		expect(merged).toEqual([
			{ email: 'owner@example.com', role: 'owner' },
			{ email: 'csv@example.com', role: 'member' },
			{ email: 'manual@example.com', role: 'owner' },
		]);
	});

	test('dedupes across all three sources case-insensitively, keeping the first occurrence', () => {
		const merged = mergeInitialUsers({
			owners: [{ email: 'shared@example.com' }],
			parsedMembers: [{ email: 'Shared@Example.com', role: 'member' }],
			manualMembers: [{ email: 'SHARED@EXAMPLE.COM', role: 'member' }],
		});

		expect(merged).toEqual([{ email: 'shared@example.com', role: 'owner' }]);
	});

	test('drops blank emails', () => {
		const merged = mergeInitialUsers({
			owners: [{ email: '   ' }],
			parsedMembers: [],
			manualMembers: [{ email: 'member@example.com', role: 'member' }],
		});

		expect(merged).toEqual([{ email: 'member@example.com', role: 'member' }]);
	});
});

describe('suggestTenantCode', () => {
	test.each([
		['an Arabic name', 'مرحبا بالعالم'],
		['a Japanese name', '株式会社'],
		['an emoji name', '🚀🚀🚀'],
		['a name too short', 'Ab'],
	])('is empty for %s', (_label, name) => {
		expect(suggestTenantCode(name)).toBe('');
	});

	test('keeps only the Latin part of a mixed name', () => {
		expect(suggestTenantCode('مرحبا Acme Studio')).toBe('acme-studio');
	});

	test('never ends with a hyphen when the cut falls on one', () => {
		const name = `${'a'.repeat(39)} bbb`;
		const code = suggestTenantCode(name);
		expect(code).toBe('a'.repeat(39));
		expect(isValidTenantCode(code)).toBe(true);
	});

	test('is always valid or empty', () => {
		for (const name of ['Café Crème', 'x', 'A - B', '---', 'Œuvre 🚀 & Cie']) {
			const code = suggestTenantCode(name);
			expect(code === '' || isValidTenantCode(code)).toBe(true);
		}
	});
});

describe('slugifyTenantCode', () => {
	test('drops characters it cannot spell instead of transliterating', () => {
		expect(slugifyTenantCode('مرحبا')).toBe('');
	});
});

describe('parseCsv with semicolons', () => {
	test('keys the rows by header and keeps a quoted decimal comma', () => {
		expect(parseCsv('email;role;note\r\na@b.co;owner;"1,5"\r\n')).toEqual([
			{ email: 'a@b.co', role: 'owner', note: '1,5' },
		]);
	});
});

describe('typedTenantCode', () => {
	test('folds œ, æ, ß and ø as the suggestion does', () => {
		expect(typedTenantCode('Cœur')).toBe('coeur');
		expect(typedTenantCode('Æther')).toBe('aether');
		expect(typedTenantCode('Straße')).toBe('strasse');
		expect(typedTenantCode('Øst')).toBe('ost');
		expect(typedTenantCode('Cœur')).toBe(suggestTenantCode('Cœur'));
	});

	test('lets a hyphen be typed before the next word', () => {
		expect(typedTenantCode('Acme-')).toBe('acme-');
		expect(typedTenantCode('Acme Corp')).toBe('acme-corp');
	});

	test('drops other scripts and a leading hyphen', () => {
		expect(typedTenantCode('مرحبا')).toBe('');
		expect(typedTenantCode('-Café')).toBe('cafe');
	});
});

describe('member import with roles', () => {
	test.each(['E-mail', 'e-mail', 'Adresse e-mail', 'EMAIL'])(
		'recognises the header %s',
		(header) => {
			const rows = parseCsv(`${header};role\na@b.co;admin\n`);
			const outcome = buildMemberImportOutcome({ rows, existingEmails: [] });
			expect(outcome.valid).toEqual([{ email: 'a@b.co', role: 'owner' }]);
		},
	);

	test('reads a French Excel header with an accented role column', () => {
		const rows = parseCsv('email;rôle\r\na@b.co;admin\r\n');
		const outcome = buildMemberImportOutcome({ rows, existingEmails: [] });
		expect(outcome.valid).toEqual([{ email: 'a@b.co', role: 'owner' }]);
	});

	test('counts a role it does not know and leaves the row out', () => {
		const rows = parseCsv('email,role\na@b.co,editor\nc@d.co,member\n');
		const outcome = buildMemberImportOutcome({ rows, existingEmails: [] });
		expect(outcome.unknownRoleCount).toBe(1);
		expect(outcome.valid).toEqual([{ email: 'c@d.co', role: 'member' }]);
	});
});

describe('skipped-row messages', () => {
	test.each(['parsed-file-invalid-rows', 'parsed-file-unknown-role-rows'])(
		'%s has a singular form in both languages',
		(key) => {
			const en: Record<string, string> = enResource.common;
			const fr: Record<string, string> = frResource.common;
			expect(en[`${key}_one`]).toMatch(/^\{\{count\}\} row /);
			expect(fr[`${key}_one`]).toMatch(/^\{\{count\}\} ligne /);
		},
	);
});
