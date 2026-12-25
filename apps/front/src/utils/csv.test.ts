import { describe, expect, test } from 'vitest';
import { parseCsvRows } from '~/lib/csv/parse-csv-rows';

import { buildCsv, csvSeparatorFor } from './csv';

const MARK = '\uFEFF';

describe('csvSeparatorFor', () => {
	test.each([
		['fr', ';'],
		['fr-FR', ';'],
		['FR', ';'],
		['en', ','],
		['en-US', ','],
		['de', ','],
		[undefined, ','],
		[null, ','],
	])('%s gives %s', (language, expected) => {
		expect(csvSeparatorFor(language)).toBe(expected);
	});
});

describe('buildCsv', () => {
	test('joins with a comma in English and a semicolon in French', () => {
		const rows = [
			['Name', 'Value'],
			['a', 'b'],
		];

		expect(buildCsv(rows, 'en')).toBe(`${MARK}Name,Value\r\na,b`);
		expect(buildCsv(rows, 'fr')).toBe(`${MARK}Name;Value\r\na;b`);
	});

	test.each(['en', 'fr'])(
		'quotes commas, semicolons, quotes and line breaks in %s',
		(language) => {
			const separator = csvSeparatorFor(language);
			expect(
				buildCsv(
					[['a,b', 'c;d', 'say "hi"', 'line 1\r\nline 2', 'line\nbreak']],
					language,
				),
			).toBe(
				`${MARK}"a,b"${separator}"c;d"${separator}"say ""hi"""${separator}"line 1\r\nline 2"${separator}"line\nbreak"`,
			);
		},
	);

	test.each(['en', 'fr'])(
		'neutralizes formulas in every cell, also after the separator (%s)',
		(language) => {
			const separator = csvSeparatorFor(language);
			expect(
				buildCsv(
					[
						['Value', ' \t=HYPERLINK("https://attacker.example")'],
						['\u0000=1+1', '\u0007+SUM(A1:A2)'],
						['\u001b@cmd', '+SUM(A1:A2)'],
						[-2, null],
					],
					language,
				),
			).toBe(
				`${MARK}Value${separator}"' \t=HYPERLINK(""https://attacker.example"")"\r\n'\u0000=1+1${separator}'\u0007+SUM(A1:A2)\r\n'\u001b@cmd${separator}'+SUM(A1:A2)\r\n'-2${separator}`,
			);
		},
	);

	test('writes the byte-order mark once', () => {
		const csv = buildCsv([['é']], 'fr');

		expect(csv.startsWith(MARK)).toBe(true);
		expect(csv.indexOf(MARK, 1)).toBe(-1);
		expect(buildCsv([[`${MARK}é`]], 'fr')).toBe(`${MARK}é`);
	});

	test('round-trips through our own parser', () => {
		const rows = [
			['email', 'name'],
			['a@example.com', 'Alex, "Ace"; Jr'],
			['b@example.com', 'line 1\nline 2'],
		];

		expect(parseCsvRows(buildCsv(rows, 'en').slice(1))).toEqual(rows);
	});
});
