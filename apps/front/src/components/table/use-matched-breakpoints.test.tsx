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

/** A window of `windowWidth` px, with a main area of `mainWidth` px (none
 * when `mainWidth` is undefined). */
const mount = (windowWidth: number, mainWidth?: number) => {
	vi.stubGlobal('ResizeObserver', FakeResizeObserver);
	vi.stubGlobal('matchMedia', (query: string) => ({
		matches: windowWidth >= Number(/(\d+)px/.exec(query)?.[1]),
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	if (mainWidth === undefined) {
		return { resize: () => {} };
	}
	let width = mainWidth;
	const main = document.createElement('main');
	main.setAttribute('data-slot', 'app-shell-main');
	Object.defineProperty(main, 'offsetWidth', { get: () => width });
	document.body.append(main);

	return {
		resize: (next: number) => {
			width = next;
			act(() => notify());
		},
	};
};

const matched = (breakpoints: number[]) =>
	renderHook(() => useMatchedBreakpoints(breakpoints)).result;

afterEach(() => {
	cleanup();
	document.body.replaceChildren();
	vi.unstubAllGlobals();
});

describe('useMatchedBreakpoints inside the shared frame', () => {
	test('a 900 px window without a side panel hides a 1024 column', () => {
		mount(900, 844);
		expect([...matched([768, 1024]).current]).toEqual([768]);
	});

	test('a 768 px window with the panel open (main 465) hides a 768 column, and shows it once the room is there', () => {
		const { resize } = mount(768, 465);
		const result = matched([768]);
		expect([...result.current]).toEqual([]);

		resize(712);
		expect([...result.current]).toEqual([768]);
	});

	test('a 1024 px window with the panel open (main 721) shows a 1024 column', () => {
		mount(1024, 721);
		expect([...matched([1024]).current]).toEqual([1024]);
	});

	test('without the frame it follows the window', () => {
		mount(768);
		expect([...matched([768, 1024]).current]).toEqual([768]);
	});
});
