import { describe, expect, test } from 'vitest';

import { destinationLimits } from './_thread-preview-fixtures';

describe('destinationLimits', () => {
	test('builds the thread-preview limits for a text length and image count', () => {
		expect(destinationLimits(300, 4)).toEqual({
			textLimits: [{ unit: 'graphemes', max: 300 }],
			maxImages: 4,
			maxImageBytes: 1_000_000,
			acceptedImageContentTypes: ['image/png'],
		});
	});

	test('keeps the two parameters independent', () => {
		expect(destinationLimits(10, 2)).toEqual({
			textLimits: [{ unit: 'graphemes', max: 10 }],
			maxImages: 2,
			maxImageBytes: 1_000_000,
			acceptedImageContentTypes: ['image/png'],
		});
	});

	test('each call owns its arrays', () => {
		const first = destinationLimits(300, 4);
		const second = destinationLimits(300, 4);

		first.textLimits.push({ unit: 'bytes', max: 1 });
		first.acceptedImageContentTypes.push('image/jpeg');

		expect(second.textLimits).toEqual([{ unit: 'graphemes', max: 300 }]);
		expect(second.acceptedImageContentTypes).toEqual(['image/png']);
	});
});
