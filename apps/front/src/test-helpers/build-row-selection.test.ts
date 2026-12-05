import { describe, expect, test } from 'vitest';

import { buildRowSelection } from './build-row-selection';

describe('buildRowSelection', () => {
	test('maps every id to a checked row and a selected key', () => {
		const selection = buildRowSelection(['a', 'b']);

		expect(selection.rowSelection).toEqual({ a: true, b: true });
		expect(selection.selectedKeys).toEqual(new Set(['a', 'b']));
		expect(selection.selectedCount).toBe(2);
		expect(selection.isSelectionMode).toBe(true);
	});

	test('is in selection mode with nothing selected', () => {
		const selection = buildRowSelection([]);

		expect(selection.rowSelection).toEqual({});
		expect(selection.selectedKeys).toEqual(new Set());
		expect(selection.selectedCount).toBe(0);
		expect(selection.isSelectionMode).toBe(true);
	});

	test('handlers are inert', () => {
		const selection = buildRowSelection(['a']);

		expect(selection.onSelectionChange(new Set(['a']))).toBeUndefined();
		expect(selection.clearSelection()).toBeUndefined();
	});

	test('each call owns its own collections', () => {
		const first = buildRowSelection(['a']);
		const second = buildRowSelection(['a']);
		const firstKeys = first.selectedKeys;
		const secondKeys = second.selectedKeys;

		if (!(firstKeys instanceof Set) || !(secondKeys instanceof Set)) {
			throw new Error('expected both selections to carry a Set');
		}

		firstKeys.add('b');

		expect(secondKeys).toEqual(new Set(['a']));
	});
});
