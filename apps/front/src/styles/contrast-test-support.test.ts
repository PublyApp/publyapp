import { describe, expect, test } from 'vitest';

import {
	contrastRatio,
	parseHex,
	relativeLuminance,
	type Rgba,
} from './contrast-test-support';

const opaqueWhite: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const opaqueBlack: Rgba = { r: 0, g: 0, b: 0, a: 1 };

describe('parseHex', () => {
	test('expands a three-digit shorthand', () => {
		expect(parseHex('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
	});

	test('parses the six-digit form in either case', () => {
		expect(parseHex('#1A2b3C')).toEqual({ r: 26, g: 43, b: 60, a: 1 });
	});

	test('parses eight digits as channels plus alpha', () => {
		expect(parseHex('#1a2b3c80')).toEqual({
			r: 26,
			g: 43,
			b: 60,
			a: 128 / 255,
		});
	});

	test('expands a four-digit shorthand with alpha', () => {
		expect(parseHex('#abcd')).toEqual({
			r: 170,
			g: 187,
			b: 204,
			a: 221 / 255,
		});
	});

	test('trims surrounding whitespace', () => {
		expect(parseHex(' #000 ')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
	});

	test.each(['000', '#12345', '#1234567', 'rgb(0,0,0)', ''])(
		'rejects %s',
		(value) => {
			expect(() => parseHex(value)).toThrow('Not a hex colour');
		},
	);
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
		expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 10);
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
		expect(contrastRatio('#ffffff', opaqueBlack)).toBeCloseTo(21, 10);
	});

	test('rejects a translucent hex string instead of measuring it as opaque', () => {
		expect(() => contrastRatio('#ffffff80', '#000000')).toThrow(
			/Translucent colour/,
		);
	});
});
