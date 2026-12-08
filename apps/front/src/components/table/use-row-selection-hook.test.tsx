/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { type TableSelection, useRowSelection } from './use-row-selection';

const keysOf = (selection: TableSelection): string[] =>
	selection === 'all' ? [] : Array.from(selection);

describe('useRowSelection', () => {
	test('prunes selected rows that leave the visible page', () => {
		const { result, rerender } = renderHook(
			({ ids }: { ids: string[] }) => useRowSelection(ids),
			{ initialProps: { ids: ['a', 'b'] } },
		);

		act(() => result.current.onSelectionChange(new Set(['a', 'b'])));
		expect(result.current.selectedCount).toBe(2);

		rerender({ ids: ['b', 'c'] });

		expect(keysOf(result.current.selectedKeys)).toEqual(['b']);
	});

	test('a fresh array with the same ids keeps the selection and callback', () => {
		const { result, rerender } = renderHook(
			({ ids }: { ids: string[] }) => useRowSelection(ids),
			{ initialProps: { ids: ['a', 'b'] } },
		);
		act(() => result.current.onSelectionChange(new Set(['a'])));
		const callback = result.current.onSelectionChange;

		rerender({ ids: ['a', 'b'] });

		expect(result.current.selectedCount).toBe(1);
		expect(result.current.onSelectionChange).toBe(callback);
	});

	test('"all" selects exactly the rows visible after a page change', () => {
		const { result, rerender } = renderHook(
			({ ids }: { ids: string[] }) => useRowSelection(ids),
			{ initialProps: { ids: ['a'] } },
		);

		rerender({ ids: ['x', 'y'] });
		act(() => result.current.onSelectionChange('all'));

		expect(keysOf(result.current.selectedKeys).sort()).toEqual(['x', 'y']);
	});
});
