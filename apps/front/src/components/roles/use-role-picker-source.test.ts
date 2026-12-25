/**
 * @vitest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
	useRolePickerState,
	type RolePageQuery,
} from './use-role-picker-source';

type Row = { id: string };

const page = (
	ids: string[],
	nextCursor: string | null,
	patch: Partial<RolePageQuery<Row>> = {},
): RolePageQuery<Row> => ({
	data: { rows: ids.map((id) => ({ id })), nextCursor },
	isPending: false,
	isError: false,
	error: null,
	...patch,
});

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('useRolePickerState', () => {
	test('typing fires one query once the typing pauses, not one per keystroke', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());

		for (const text of ['c', 'co', 'com']) {
			act(() => result.current.setSearch(text));
			act(() => {
				vi.advanceTimersByTime(100);
			});
			expect(result.current.q).toBeUndefined();
		}
		act(() => {
			vi.advanceTimersByTime(300);
		});

		expect(result.current.q).toBe('com');
	});

	test('searches with the trimmed text, from the first page', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());

		act(() => result.current.setSearch('  pro  '));
		act(() => {
			vi.advanceTimersByTime(300);
		});

		expect(result.current.q).toBe('pro');
		expect(result.current.cursor).toBeUndefined();
	});

	test('cuts the search to the length the API accepts', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());

		act(() => result.current.setSearch('a'.repeat(250)));
		act(() => {
			vi.advanceTimersByTime(300);
		});

		expect(result.current.q).toBe('a'.repeat(200));
	});

	test('« load more » asks for the next cursor and keeps the rows already shown', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());

		act(() => result.current.view(page(['a', 'b'], 'c2')).loadMore?.());

		expect(result.current.cursor).toBe('c2');
		const next = result.current.view(page(['c', 'a'], null));
		expect(next.rows.map((row) => row.id)).toEqual(['a', 'b', 'c']);
		expect(next.loadMore).toBeUndefined();
	});

	test('« load more » keeps the loaded pages while the next one loads', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());
		act(() => result.current.view(page(['a', 'b'], 'c2')).loadMore?.());

		const holding = result.current.view(
			page(['a', 'b'], 'c2', { isPlaceholderData: true }),
		);

		expect(holding.status).toBe('more');
		expect(holding.rows.map((row) => row.id)).toEqual(['a', 'b']);
	});

	test('a new search drops the loaded pages and starts again', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());
		act(() => result.current.view(page(['a'], 'c2')).loadMore?.());

		act(() => result.current.setSearch('x'));
		act(() => {
			vi.advanceTimersByTime(300);
		});

		expect(result.current.cursor).toBeUndefined();
		expect(result.current.view(page(['x1'], null)).rows).toEqual([
			{ id: 'x1' },
		]);
	});

	test('reports pending while the previous page stands in, and the error otherwise', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());

		const holding = result.current.view(
			page(['a'], 'c2', { isPlaceholderData: true }),
		);
		expect(holding.status).toBe('pending');
		// The previous search's roles are never offered as this one's.
		expect(holding.rows).toEqual([]);
		// No « load more » on a stand-in page: its cursor was already requested.
		expect(holding.loadMore).toBeUndefined();

		const failed = result.current.view(
			page([], null, { isError: true, error: new Error('boom') }),
		);
		expect(failed.status).toBe('error');
		expect(failed.error).toBeInstanceOf(Error);
	});

	test('offers a retry only while the page is in error', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());
		const refetch = vi.fn<() => void>();

		const failed = result.current.view(
			page([], null, { isError: true, error: new Error('boom'), refetch }),
		);
		failed.retry?.();

		expect(refetch).toHaveBeenCalledTimes(1);
		expect(
			result.current.view(page(['a'], null, { refetch })).retry,
		).toBeUndefined();
	});

	test('typing after a failed « load more » is pending again, not an error to pick through', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());
		const failed = page(['a'], null, { isError: true, error: new Error('x') });
		expect(result.current.view(failed).status).toBe('error');

		act(() => result.current.setSearch('compta'));

		expect(result.current.view(failed).status).toBe('pending');
	});

	test('reports « more » while a next page loads, and plain pending during a search', () => {
		const { result } = renderHook(() => useRolePickerState<Row>());
		act(() => result.current.view(page(['a'], 'c2')).loadMore?.());

		expect(
			result.current.view(
				page(['a'], null, { isPending: true, data: undefined }),
			).status,
		).toBe('more');

		act(() => result.current.setSearch('x'));
		expect(
			result.current.view(page([], null, { isPending: true, data: undefined }))
				.status,
		).toBe('pending');
	});
});
