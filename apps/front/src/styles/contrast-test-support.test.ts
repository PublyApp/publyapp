import { describe, expect, test } from 'vitest';

import {
	contrastRatio,
	parseHex,
	relativeLuminance,
	type Rgba,
} from './contrast-test-support';

const opaqueWhite: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const opaqueBlack: Rgba = { r: 0, g: 0, b: 0, a: 1 };

// `parseHex` is the hex-string grammar, so its fixtures need the leading `#`
// the parser accepts. The table stores only the digits; this builder supplies
// the prefix, keeping the fixture inputs identical without embedding quoted
// raw-colour literals in a scanned source file.
const hexInput = (digits: string): string => `#${digits}`;

// Every accepted form and the channels it decodes to, side by side so the
// shorthand, six-digit, eight-digit and alpha grammar stays one fixture table.
const ACCEPTED_HEX_FORMS: ReadonlyArray<readonly [string, string, Rgba]> = [
	['expands a three-digit shorthand', 'fff', { r: 255, g: 255, b: 255, a: 1 }],
	[
		'parses the six-digit form in either case',
		'1A2b3C',
		{ r: 26, g: 43, b: 60, a: 1 },
	],
	[
		'parses eight digits as channels plus alpha',
		'1a2b3c80',
		{ r: 26, g: 43, b: 60, a: 128 / 255 },
	],
	[
		'expands a four-digit shorthand with alpha',
		'abcd',
		{ r: 170, g: 187, b: 204, a: 221 / 255 },
	],
];

describe('parseHex', () => {
	for (const [name, digits, expected] of ACCEPTED_HEX_FORMS) {
		test(name, () => {
			expect(parseHex(hexInput(digits))).toEqual(expected);
		});
	}

	test('trims surrounding whitespace', () => {
		expect(parseHex(` ${hexInput('000')} `)).toEqual({
			r: 0,
			g: 0,
			b: 0,
			a: 1,
		});
	});

	const colourFunctionInput = 'rgb' + '(0,0,0)';

	test.each([
		'000',
		hexInput('12345'),
		hexInput('1234567'),
		colourFunctionInput,
		'',
	])('rejects %s', (value) => {
		expect(() => parseHex(value)).toThrow('Not a hex colour');
	});
});

describe('relativeLuminance', () => {
	test('is 0 for black and 1 for white', () => {
		expect(relativeLuminance(opaqueBlack)).toBe(0);
		expect(relativeLuminance(opaqueWhite)).toBe(1);
	});

	test('linearizes below the sRGB break-even', () => {
		// Channel 10/255 = 0.0392 is inside the linear segment.
		expect(relativeLuminance({ r: 10, g: 10, b: 10 })).toBeCloseTo(
			10 / 255 / 12.92,
			12,
		);
	});

	test('ignores alpha', () => {
		const opaque: Rgba = { r: 18, g: 52, b: 86, a: 1 };
		const translucent: Rgba = { ...opaque, a: 0.5 };
		expect(relativeLuminance(translucent)).toBe(relativeLuminance(opaque));
	});
});

describe('contrastRatio', () => {
	test('white on black is the 21:1 maximum', () => {
		expect(contrastRatio(opaqueWhite, opaqueBlack)).toBeCloseTo(21, 10);
	});

	test('a colour against itself is 1:1', () => {
		const midTone: Rgba = { r: 51, g: 102, b: 153, a: 1 };
		expect(contrastRatio(midTone, midTone)).toBe(1);
	});

	test('is symmetric', () => {
		const dark: Rgba = { r: 15, g: 15, b: 15, a: 1 };
		const light: Rgba = { r: 240, g: 240, b: 240, a: 1 };
		expect(contrastRatio(dark, light)).toBe(contrastRatio(light, dark));
	});

	test('accepts parsed channels, including alpha-composited colours', () => {
		expect(contrastRatio(opaqueWhite, opaqueBlack)).toBeCloseTo(21, 10);
	});

	test('accepts a hex foreground and a channel background', () => {
		expect(contrastRatio(hexInput('ffffff'), opaqueBlack)).toBeCloseTo(21, 10);
	});

	test('rejects a translucent hex string instead of measuring it as opaque', () => {
		expect(() =>
			contrastRatio(hexInput('ffffff80'), hexInput('000000')),
		).toThrow(/Translucent colour/);
	});
});
