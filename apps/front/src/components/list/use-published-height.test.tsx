/**
 * @vitest-environment jsdom
 */
import { act, cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { usePublishedHeight } from './use-published-height';

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const Probe = ({ onHeight }: { onHeight: (height: number) => void }) => {
	const ref = useRef<HTMLDivElement>(null);
	usePublishedHeight(ref, onHeight);
	return <div ref={ref} />;
};

describe('usePublishedHeight', () => {
	test('reports the height now, at every resize, and stops on unmount', () => {
		let resize: () => void = () => {};
		const disconnect = vi.fn<() => void>();
		const observe = vi.fn<(node: Element) => void>();
		vi.stubGlobal(
			'ResizeObserver',
			class {
				constructor(callback: () => void) {
					resize = callback;
				}
				observe = observe;
				disconnect = disconnect;
			},
		);
		vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(56);
		const onHeight = vi.fn<(height: number) => void>();
		const { unmount } = render(<Probe onHeight={onHeight} />);

		expect(observe).toHaveBeenCalledWith(expect.any(HTMLElement));
		expect(onHeight).toHaveBeenLastCalledWith(56);
		onHeight.mockClear();
		act(() => resize());
		expect(onHeight).toHaveBeenCalledWith(56);
		unmount();
		expect(disconnect).toHaveBeenCalled();
	});
});
