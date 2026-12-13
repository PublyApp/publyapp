/**
 * @vitest-environment jsdom
 */
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { useFilePreview } from './_post-image-card';

const createObjectURL = vi.fn<(file: File) => string>();
const revokeObjectURL = vi.fn<(url: string) => void>();

beforeEach(() => {
	let counter = 0;
	createObjectURL.mockImplementation(() => `blob:preview-${++counter}`);
	vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	createObjectURL.mockReset();
	revokeObjectURL.mockReset();
});

const fileNamed = (name: string) => new File(['x'], name);

describe('useFilePreview', () => {
	test('ItShouldHaveNoPreviewWithoutAFile', () => {
		const { result } = renderHook(() => useFilePreview(null));

		expect(result.current).toBeNull();
		expect(createObjectURL).not.toHaveBeenCalled();
	});

	test('ItShouldCreateOneUrlPerFileAndRevokeItOnUnmount', () => {
		const file = fileNamed('a.png');

		const { result, unmount } = renderHook(() => useFilePreview(file));

		expect(result.current).toBe('blob:preview-1');
		expect(createObjectURL).toHaveBeenCalledTimes(1);
		expect(revokeObjectURL).not.toHaveBeenCalled();

		unmount();

		expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1');
	});

	test('ItShouldReplaceAndRevokeThePreviousUrlWhenTheFileChanges', () => {
		const { result, rerender } = renderHook(
			({ file }: { file: File | null }) => useFilePreview(file),
			{ initialProps: { file: fileNamed('a.png') as File | null } },
		);
		expect(result.current).toBe('blob:preview-1');

		rerender({ file: fileNamed('b.png') });

		expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1');
		expect(result.current).toBe('blob:preview-2');

		rerender({ file: null });

		expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-2');
		expect(result.current).toBeNull();
	});

	test('ItShouldKeepTheSameUrlAcrossRendersOfTheSameFile', () => {
		const file = fileNamed('a.png');
		const { result, rerender } = renderHook(() => useFilePreview(file));

		rerender();
		rerender();

		expect(result.current).toBe('blob:preview-1');
		expect(createObjectURL).toHaveBeenCalledTimes(1);
	});
});
