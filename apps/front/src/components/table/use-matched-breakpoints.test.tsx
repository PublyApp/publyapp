/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { useMatchedBreakpoints } from './use-matched-breakpoints';

let notify: () => void = () => {};

class FakeResizeObserver {
	constructor(callback: () => void) {
		notify = callback;
	}
	observe() {}
	disconnect() {}
}

const mountMain = (width: number) => {
	const main = document.createElement('main');
	main.setAttribute('data-slot', 'app-shell-main');
	Object.defineProperty(main, 'clientWidth', {
		configurable: true,
		get: () => width,
	});
	document.body.append(main);

	return {
		main,
		resize: (next: number) => {
			width = next;
			act(() => notify());
		},
	};
};

afterEach(() => {
	cleanup();
	document.body.replaceChildren();
	vi.unstubAllGlobals();
});

describe('useMatchedBreakpoints inside the shared frame', () => {
	test('follows the width of the main area, not of the window', () => {
		vi.stubGlobal('ResizeObserver', FakeResizeObserver);
		// A 768 px window with the side panel open leaves 465 px.
		const { resize } = mountMain(465);
		const { result } = renderHook(() => useMatchedBreakpoints([768, 1024]));

		expect([...result.current]).toEqual([]);

		resize(712);
		expect([...result.current]).toEqual([768]);

		// 1024 px wide with the panel open: 721 px.
		resize(721);
		expect([...result.current]).toEqual([768, 1024]);
	});

	test('without the frame it keeps following the window', () => {
		vi.stubGlobal(
			'matchMedia',
			(query: string) =>
				({
					matches: query.includes('768'),
					addEventListener: () => {},
					removeEventListener: () => {},
				}) as unknown as MediaQueryList,
		);
		const { result } = renderHook(() => useMatchedBreakpoints([768, 1024]));

		expect([...result.current]).toEqual([768]);
	});
});
