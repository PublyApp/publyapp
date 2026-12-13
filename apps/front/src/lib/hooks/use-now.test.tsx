/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { useNow } from './use-now';

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe('useNow', () => {
	test('is stable within a day, across re-renders', () => {
		vi.setSystemTime(new Date(2026, 11, 31, 10, 0, 0));
		const { result, rerender } = renderHook(() => useNow());
		const first = result.current;

		act(() => {
			vi.advanceTimersByTime(60 * 60 * 1000);
		});
		rerender();

		expect(result.current).toBe(first);
		expect(first.getFullYear()).toBe(2026);
	});

	test('advances at local midnight, including the year', () => {
		vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 0));
		const { result } = renderHook(() => useNow());
		expect(result.current.getFullYear()).toBe(2026);
		expect(result.current.getDate()).toBe(31);

		act(() => {
			vi.advanceTimersByTime(61 * 1000);
		});

		expect(result.current.getFullYear()).toBe(2027);
		expect(result.current.getDate()).toBe(1);
	});

	test('stops its timer on unmount', () => {
		vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0));
		const { unmount } = renderHook(() => useNow());
		expect(vi.getTimerCount()).toBe(1);

		unmount();

		expect(vi.getTimerCount()).toBe(0);
	});
});
