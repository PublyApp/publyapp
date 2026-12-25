/**
 * @vitest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

type BlockerOptions = {
	shouldBlockFn: () => boolean;
	enableBeforeUnload?: () => boolean;
};

const mocks = vi.hoisted(() => ({
	options: undefined as
		| { shouldBlockFn: () => boolean; enableBeforeUnload?: () => boolean }
		| undefined,
}));

vi.mock('@tanstack/react-router', () => ({
	useBlocker: (options: BlockerOptions) => {
		mocks.options = options;

		return { status: 'idle' };
	},
}));

import { useUnsavedChangesGuard } from './use-unsaved-changes-guard';

const setup = (isDirty: boolean) => {
	const onOpenChange = vi.fn<(isOpen: boolean) => void>();
	const hook = renderHook(() =>
		useUnsavedChangesGuard({ isOpen: true, isDirty, onOpenChange }),
	);

	return { onOpenChange, ...hook };
};

describe('useUnsavedChangesGuard', () => {
	test('navigation is blocked only while the open form is dirty', () => {
		expect(setup(true).result.current && mocks.options?.shouldBlockFn()).toBe(
			true,
		);
		expect(setup(false).result.current && mocks.options?.shouldBlockFn()).toBe(
			false,
		);
	});

	test('a clean close goes straight through, a dirty one asks', () => {
		const clean = setup(false);
		act(() => clean.result.current.requestClose());
		expect(clean.onOpenChange).toHaveBeenCalledWith(false);

		const dirty = setup(true);
		act(() => dirty.result.current.requestClose());
		expect(dirty.onOpenChange).not.toHaveBeenCalled();
		expect(dirty.result.current.dialogs.isDiscardOpen).toBe(true);
		act(() => dirty.result.current.dialogs.onDiscard());
		expect(dirty.onOpenChange).toHaveBeenCalledWith(false);
	});

	test('a programmatic close (after a save) lifts the navigation block', () => {
		const dirty = setup(true);

		act(() => dirty.result.current.setOpen(false));

		expect(mocks.options?.shouldBlockFn()).toBe(false);
	});

	test('the browser asks « Leave site? » only while the open form is dirty', () => {
		setup(false);
		expect(mocks.options?.enableBeforeUnload?.()).toBe(false);

		setup(true);
		expect(mocks.options?.enableBeforeUnload?.()).toBe(true);
	});
});
