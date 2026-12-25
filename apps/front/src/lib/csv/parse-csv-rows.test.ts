import { describe, expect, test } from 'vitest';

import { normalizeCsvHeader, parseCsvRows } from './parse-csv-rows';

describe('parseCsvRows', () => {
	test('splits comma-separated rows on LF', () => {
		expect(parseCsvRows('email,role\na@example.com,member\n')).toEqual([
			['email', 'role'],
			['a@example.com', 'member'],
		]);
	});

	test('accepts a last row without a trailing newline', () => {
		expect(parseCsvRows('a,b')).toEqual([['a', 'b']]);
	});

	test('treats the trailing newline as a line ending, not a row', () => {
		expect(parseCsvRows('a,b\n\n')).toEqual([['a', 'b']]);
	});

	test('accepts CRLF line endings', () => {
		expect(parseCsvRows('a,b\r\nc,d\r\n')).toEqual([
			['a', 'b'],
			['c', 'd'],
		]);
	});

	test('keeps commas inside quoted fields', () => {
		expect(parseCsvRows('a,"b,c",d\n')).toEqual([['a', 'b,c', 'd']]);
	});

	test('decodes escaped double quotes inside a quoted field', () => {
		expect(parseCsvRows('"say ""hi""",x\n')).toEqual([['say "hi"', 'x']]);
	});

	test('keeps newlines and carriage returns inside quoted fields', () => {
		expect(parseCsvRows('"a\r\nb",c\n')).toEqual([['a\r\nb', 'c']]);
	});

	test('drops blank lines between and after data rows', () => {
		expect(parseCsvRows('a,b\n\nc,d\n\n')).toEqual([
			['a', 'b'],
			['c', 'd'],
		]);
	});

	test('keeps empty fields around commas', () => {
		expect(parseCsvRows(',,\n')).toEqual([['', '', '']]);
	});

	test('returns no rows for empty input', () => {
		expect(parseCsvRows('')).toEqual([]);
	});
	test('reads a semicolon file, as Excel saves it in French', () => {
		expect(parseCsvRows('email;role\r\na@example.com;member\r\n')).toEqual([
			['email', 'role'],
			['a@example.com', 'member'],
		]);
	});

	test('keeps a decimal comma and a quoted semicolon inside quotes', () => {
		expect(parseCsvRows('name;price\n"a;b";"1,5"\n')).toEqual([
			['name', 'price'],
			['a;b', '1,5'],
		]);
	});

	test('picks the separator from the header line only', () => {
		expect(parseCsvRows('email,roles\na@example.com,Alpha; Beta\n')).toEqual([
			['email', 'roles'],
			['a@example.com', 'Alpha; Beta'],
		]);
	});

	test('drops a UTF-8 byte order mark', () => {
		expect(parseCsvRows('\uFEFFemail;role\na@example.com;member')).toEqual([
			['email', 'role'],
			['a@example.com', 'member'],
		]);
	});
	test('skips blank first lines before the header', () => {
		expect(parseCsvRows('\r\n\nemail;role\na@example.com;member')).toEqual([
			['email', 'role'],
			['a@example.com', 'member'],
		]);
	});

	test('obeys the sep= line Excel may write and does not return it', () => {
		expect(parseCsvRows('sep=;\r\nemail;role\r\na@example.com;member')).toEqual(
			[
				['email', 'role'],
				['a@example.com', 'member'],
			],
		);
	});

	test('reads a tab separated file', () => {
		expect(parseCsvRows('email\trole\na@example.com\tmember')).toEqual([
			['email', 'role'],
			['a@example.com', 'member'],
		]);
	});

	test('reads a file whose lines end with a lone CR', () => {
		expect(parseCsvRows('email;role\ra@example.com;member\r')).toEqual([
			['email', 'role'],
			['a@example.com', 'member'],
		]);
	});
});

describe('normalizeCsvHeader', () => {
	test('drops case, accents and a stray separator at the end', () => {
		expect(normalizeCsvHeader(' Rôle ')).toBe('role');
		expect(normalizeCsvHeader('roles;')).toBe('roles');
	});
});
