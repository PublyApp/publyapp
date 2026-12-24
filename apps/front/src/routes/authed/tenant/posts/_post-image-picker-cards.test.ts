import { describe, expect, test } from 'vitest';
import type { TenantPostImage } from '~/lib/query/tenant-post-images';

import {
	deferredCards,
	getImagePickerFlags,
	moveItem,
	onlineCards,
	type DeferredImageSelection,
} from './_post-image-picker-cards';

const image = (overrides: Partial<TenantPostImage>): TenantPostImage => ({
	id: 'asset-1',
	url: 'https://cdn.test/1.png',
	widthPx: null,
	heightPx: null,
	altText: null,
	...overrides,
});

const selection = (
	id: string,
	overrides: Partial<DeferredImageSelection> = {},
): DeferredImageSelection => ({
	id,
	file: new File(['x'], `${id}.png`, { type: 'image/png' }),
	altText: '',
	...overrides,
});

describe('moveItem', () => {
	test('moves an item forward and back', () => {
		expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
		expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
	});

	test('returns the same list for an out-of-range destination', () => {
		const items = ['a', 'b', 'c'];
		expect(moveItem(items, 0, -1)).toBe(items);
		expect(moveItem(items, 0, 3)).toBe(items);
	});
});

describe('onlineCards', () => {
	test('prefers the local alt draft over the stored alt text', () => {
		expect(
			onlineCards([image({ id: 'asset-1', altText: 'stored' })], {
				'asset-1': 'draft',
			}),
		).toEqual([
			{
				key: 'asset-1',
				url: 'https://cdn.test/1.png',
				file: null,
				altText: 'draft',
				error: '',
			},
		]);
	});

	test('falls back to the stored alt text and the url when there is no id', () => {
		const [card] = onlineCards(
			[image({ id: null, altText: 'stored', url: 'https://cdn.test/2.png' })],
			{},
		);

		expect(card.key).toBe('https://cdn.test/2.png');
		expect(card.altText).toBe('stored');
	});
});

describe('deferredCards', () => {
	test('marks a queued file the oversize check refuses', () => {
		const [card] = deferredCards(
			[selection('deferred-image-1')],
			() => 'too big',
		);

		expect(card).toEqual({
			key: 'deferred-image-1',
			url: null,
			file: expect.any(File),
			altText: '',
			error: 'too big',
		});
	});
});

describe('getImagePickerFlags', () => {
	const limits = { acceptedImageContentTypes: ['image/png'] };

	test('reports a full list and a cap only when it is finite', () => {
		expect(
			getImagePickerFlags({
				limits,
				maxImages: 4,
				count: 4,
				limitNotice: false,
			}),
		).toEqual({
			capImages: 4,
			isFull: true,
			textOnly: false,
			limitReached: false,
			hasNoCommonType: false,
		});
	});

	test('flags a destination that takes no image as text only', () => {
		expect(
			getImagePickerFlags({
				limits,
				maxImages: 0,
				count: 0,
				limitNotice: false,
			}).textOnly,
		).toBe(true);
	});

	test('flags no common type and an unbounded cap', () => {
		expect(
			getImagePickerFlags({
				limits: { acceptedImageContentTypes: [] },
				maxImages: Number.POSITIVE_INFINITY,
				count: 0,
				limitNotice: true,
			}),
		).toEqual({
			capImages: null,
			isFull: false,
			textOnly: false,
			limitReached: false,
			hasNoCommonType: true,
		});
	});
});
