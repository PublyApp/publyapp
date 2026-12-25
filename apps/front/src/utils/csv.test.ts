/** @vitest-environment jsdom */
import { describe, expect, test, vi } from 'vitest';
import { parseCsvRows } from '~/lib/csv/parse-csv-rows';
import { decodeCsvBytes } from '~/lib/csv/read-csv-file';

import { buildCsv, csvSeparatorFor } from './csv';
import { downloadFile } from './download-file';

describe('csvSeparatorFor', () => {
	test('uses a semicolon for French and a comma for English', () => {
		expect(csvSeparatorFor('fr')).toBe(';');
		expect(csvSeparatorFor('en')).toBe(',');
	});
});

describe('buildCsv', () => {
	test('joins with a comma in English and a semicolon in French', () => {
		const rows = [
			['Name', 'Value'],
			['a', 'b'],
		];

		expect(buildCsv(rows, 'en')).toBe('Name,Value\r\na,b');
		expect(buildCsv(rows, 'fr')).toBe('Name;Value\r\na;b');
	});

	test.each(['en', 'fr'] as const)(
		'quotes commas, semicolons, quotes and line breaks in %s',
		(language) => {
			const separator = csvSeparatorFor(language);
			expect(
				buildCsv(
					[['a,b', 'c;d', 'say "hi"', 'line 1\r\nline 2', 'line\nbreak']],
					language,
				),
			).toBe(
				`"a,b"${separator}"c;d"${separator}"say ""hi"""${separator}"line 1\r\nline 2"${separator}"line\nbreak"`,
			);
		},
	);

	test.each(['en', 'fr'] as const)(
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
				`Value${separator}"' \t=HYPERLINK(""https://attacker.example"")"\r\n'\u0000=1+1${separator}'\u0007+SUM(A1:A2)\r\n'\u001b@cmd${separator}'+SUM(A1:A2)\r\n'-2${separator}`,
			);
		},
	);
});

describe('the downloaded CSV file', () => {
	const rows = [
		['Email', 'Name'],
		['a@example.com', 'Élodie, "Ace"; Jr'],
		['b@example.com', 'line 1\nline 2'],
	];

	const download = async (language: 'en' | 'fr'): Promise<Uint8Array> => {
		const blobs: Blob[] = [];
		URL.createObjectURL = (object) => {
			if (object instanceof Blob) {
				blobs.push(object);
			}
			return 'blob:x';
		};
		URL.revokeObjectURL = () => undefined;
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
			() => undefined,
		);
		downloadFile({
			data: buildCsv(rows, language),
			fileName: 'export.csv',
			mimeType: 'text/csv;charset=utf-8',
		});
		return new Uint8Array(await blobs[0]!.arrayBuffer());
	};

	test.each(['en', 'fr'] as const)(
		'starts with exactly one byte-order mark and reads back whole in %s',
		async (language) => {
			const bytes = await download(language);

			expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
			expect(Array.from(bytes.subarray(3, 6))).not.toEqual([0xef, 0xbb, 0xbf]);
			expect(parseCsvRows(decodeCsvBytes(bytes))).toEqual(rows);
		},
	);
});
