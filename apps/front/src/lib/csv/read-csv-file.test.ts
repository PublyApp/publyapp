import { describe, expect, test } from 'vitest';

import { decodeCsvBytes } from './read-csv-file';

const latin1 = (text: string) =>
	Uint8Array.from(text, (char) => char.charCodeAt(0));

describe('decodeCsvBytes', () => {
	test('reads UTF-8 text', () => {
		expect(decodeCsvBytes(new TextEncoder().encode('Équipe éditoriale'))).toBe(
			'Équipe éditoriale',
		);
	});

	test('reads a French Excel file saved in Windows-1252', () => {
		expect(decodeCsvBytes(latin1('a@b.co;Équipe éditoriale'))).toBe(
			'a@b.co;Équipe éditoriale',
		);
	});

	test('reads UTF-16 with its byte order mark', () => {
		const le = Uint8Array.from([0xff, 0xfe, 0xc9, 0x00, 0x71, 0x00]);
		const be = Uint8Array.from([0xfe, 0xff, 0x00, 0xc9, 0x00, 0x71]);
		expect(decodeCsvBytes(le)).toBe('Éq');
		expect(decodeCsvBytes(be)).toBe('Éq');
	});

	test('reads UTF-8 with a mark', () => {
		const bytes = new Uint8Array([
			0xef,
			0xbb,
			0xbf,
			...new TextEncoder().encode('É'),
		]);
		expect(decodeCsvBytes(bytes)).toBe('É');
	});
});
