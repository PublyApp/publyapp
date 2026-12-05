import { describe, expect, test } from 'vitest';

import { parseCsvRows } from './parse-csv-rows';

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
});
