import { describe, expect, test } from 'vitest';

import {
	FLUID_COLUMN_MIN_WIDTH,
	tableMinWidth,
	resolveColumnWidth,
} from './column-display-meta';

describe('resolveColumnWidth', () => {
	const meta = { width: 200, pinWidthAbove: 768, widthBelowPin: 48 };

	test('keeps the width from the pin breakpoint up, a narrow one below it', () => {
		expect(resolveColumnWidth(meta, new Set([768]))).toBe(200);
		expect(resolveColumnWidth(meta, new Set())).toBe(48);
	});

	test('flexes below the pin when no narrow width is given', () => {
		expect(
			resolveColumnWidth({ width: 200, pinWidthAbove: 768 }, new Set()),
		).toBeUndefined();
	});

	test('a fluid column has no fixed width, even above its pin', () => {
		expect(
			resolveColumnWidth(
				{ width: 'fluid', pinWidthAbove: 768 },
				new Set([768]),
			),
		).toBeUndefined();
	});
});

describe('tableMinWidth', () => {
	test('the fixed widths, the selection column and one floor for the fluid space', () => {
		expect(FLUID_COLUMN_MIN_WIDTH).toBe(200);
		expect(tableMinWidth([100, undefined, 40, undefined], true)).toBe(
			40 + 140 + 200,
		);
	});

	test('no floor when no column is fluid', () => {
		expect(tableMinWidth([100, 40], false)).toBe(140);
	});
});
