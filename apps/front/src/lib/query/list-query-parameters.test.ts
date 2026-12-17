import { describe, expect, test } from 'vitest';

import { toListQueryParameters } from './list-query-parameters';

describe('toListQueryParameters cursor lists', () => {
	test('trims the shared filters and stringifies the page size', () => {
		expect(
			toListQueryParameters({
				q: ' acme ',
				sortId: ' created_at ',
				sortOrder: 'desc',
				size: 50,
				pagination: { kind: 'cursor', cursor: ' cursor-1 ' },
			}),
		).toEqual({
			q: 'acme',
			sortId: 'created_at',
			sortOrder: 'desc',
			cursor: 'cursor-1',
			limit: '50',
		});
	});

	test('blank, absent and invalid values are omitted', () => {
		expect(
			toListQueryParameters({
				q: '  ',
				sortId: '',
				size: 0,
				pagination: { kind: 'cursor', cursor: null },
			}),
		).toEqual({});
	});

	test('a non-positive or fractional size is not sent as a limit', () => {
		for (const size of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
			expect(
				toListQueryParameters({
					size,
					pagination: { kind: 'cursor' },
				}).limit,
			).toBeUndefined();
		}
	});

	test('sortOrder passes through untouched', () => {
		expect(
			toListQueryParameters({
				sortOrder: 'asc',
				pagination: { kind: 'cursor' },
			}).sortOrder,
		).toBe('asc');
		expect(
			toListQueryParameters({
				sortOrder: undefined,
				pagination: { kind: 'cursor' },
			}).sortOrder,
		).toBeUndefined();
	});
});

describe('toListQueryParameters page lists', () => {
	test('sends the 1-based page and forbids a cursor key', () => {
		expect(
			toListQueryParameters({
				q: 'role',
				pagination: { kind: 'page', pageIndex: 2 },
			}),
		).toEqual({ q: 'role', page: '3' });
	});

	test('page index 0 is page 1', () => {
		expect(
			toListQueryParameters({ pagination: { kind: 'page', pageIndex: 0 } })
				.page,
		).toBe('1');
	});

	test('an absent, negative or fractional page index falls back to page 1', () => {
		for (const pageIndex of [undefined, -1, 1.5, Number.NaN]) {
			expect(
				toListQueryParameters({ pagination: { kind: 'page', pageIndex } }).page,
			).toBe('1');
		}
	});
});
