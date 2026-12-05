/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import { useTableSearchNavigate } from './use-table-search-navigate';

type Search = {
	q?: string;
	sortId?: string;
	cursor?: string;
	size?: number;
};

const serialize = (next: Search): Search => next;

describe('useTableSearchNavigate', () => {
	test('merges a partial update into the current search and replaces history', () => {
		const navigate = vi.fn();
		const search: Search = { q: 'acme', sortId: 'name', size: 20 };

		const { result } = renderHook(() =>
			useTableSearchNavigate(navigate, search, serialize),
		);

		act(() => result.current({ q: 'globex' }));

		expect(navigate).toHaveBeenCalledTimes(1);
		expect(navigate).toHaveBeenCalledWith({
			search: { q: 'globex', sortId: 'name', size: 20 },
			replace: true,
		});
	});

	test('an explicit undefined clears the field instead of keeping it', () => {
		const navigate = vi.fn();
		const search: Search = { q: 'acme', cursor: 'cursor-1' };

		const { result } = renderHook(() =>
			useTableSearchNavigate(navigate, search, serialize),
		);

		act(() => result.current({ cursor: undefined }));

		expect(navigate).toHaveBeenCalledWith({
			search: { q: 'acme', cursor: undefined },
			replace: true,
		});
	});

	test('serializes once with the merged search', () => {
		const navigate = vi.fn();
		const search: Search = { q: 'a' };
		const serializeSpy = vi.fn((next: Search) => ({ wire: next }));

		const { result } = renderHook(() =>
			useTableSearchNavigate(navigate, search, serializeSpy),
		);

		act(() => result.current({ sortId: 'created_at' }));

		expect(serializeSpy).toHaveBeenCalledWith({
			q: 'a',
			sortId: 'created_at',
		});
		expect(navigate).toHaveBeenCalledWith({
			search: { wire: { q: 'a', sortId: 'created_at' } },
			replace: true,
		});
	});
});
