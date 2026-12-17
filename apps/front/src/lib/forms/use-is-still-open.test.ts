/**
 * @vitest-environment jsdom
 */
import { renderHook } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { useIsStillOpen } from './use-is-still-open';

describe('useIsStillOpen', () => {
	test('reads true while open, false once closed or unmounted', () => {
		const view = renderHook(({ isOpen }) => useIsStillOpen(isOpen), {
			initialProps: { isOpen: true },
		});
		const isStillOpen = view.result.current;
		expect(isStillOpen()).toBe(true);

		view.rerender({ isOpen: false });
		expect(isStillOpen()).toBe(false);

		view.rerender({ isOpen: true });
		expect(isStillOpen()).toBe(true);
		view.unmount();
		expect(isStillOpen()).toBe(false);
	});
});
