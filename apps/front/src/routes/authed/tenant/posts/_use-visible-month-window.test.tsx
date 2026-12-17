/**
 * @vitest-environment jsdom
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { useVisibleMonthWindow } from './_use-visible-month-window';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe('useVisibleMonthWindow', () => {
	test('ItShouldShowTheCurrentMonth', () => {
		vi.setSystemTime(new Date(2026, 7, 15, 10));

		const { result } = renderHook(() => useVisibleMonthWindow());

		expect(result.current.from).toEqual(new Date(2026, 7, 1));
	});

	test('ItShouldKeepTheSameWindowObjectWithinTheMonth', () => {
		vi.setSystemTime(new Date(2026, 7, 15, 10));
		const { result, rerender } = renderHook(() => useVisibleMonthWindow());
		const first = result.current;

		rerender();

		expect(result.current).toBe(first);
	});

	test('ItShouldRollOverLiveAtMidnightOnTheMonthBoundary', () => {
		vi.setSystemTime(new Date(2026, 7, 31, 23, 59, 0));
		const { result } = renderHook(() => useVisibleMonthWindow());
		expect(result.current.from).toEqual(new Date(2026, 7, 1));

		act(() => {
			vi.advanceTimersByTime(2 * 60 * 1000);
		});

		expect(result.current.from).toEqual(new Date(2026, 8, 1));
	});
});
