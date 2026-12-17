import { describe, expect, test } from 'vitest';

import { resolveColumnWidth } from './column-display-meta';

describe('resolveColumnWidth', () => {
	const meta = { width: '200px', pinWidthAbove: 768, widthBelowPin: '48px' };

	test('keeps the width from the pin breakpoint up, a narrow one below it', () => {
		expect(resolveColumnWidth(meta, new Set([768]))).toBe('200px');
		expect(resolveColumnWidth(meta, new Set())).toBe('48px');
	});

	test('flexes below the pin when no narrow width is given', () => {
		expect(
			resolveColumnWidth({ width: '200px', pinWidthAbove: 768 }, new Set()),
		).toBeUndefined();
	});
});
