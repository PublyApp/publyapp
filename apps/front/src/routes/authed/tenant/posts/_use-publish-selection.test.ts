/**
 * @vitest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const limits = (maxImages: number, types: string[]) => ({
	textLimits: [{ unit: 'graphemes', max: 100 * maxImages }],
	maxImages,
	maxImageBytes: maxImages * 1000,
	acceptedImageContentTypes: types,
});

const TARGETS = [
	{
		id: 'a',
		label: 'Wide',
		provider: 'x',
		limits: limits(4, ['image/png', 'image/jpeg']),
	},
	{
		id: 'b',
		label: 'Narrow',
		provider: 'x',
		limits: limits(2, ['image/png']),
	},
];

let visible = TARGETS;

const ATTACH = {
	maxImages: 4,
	maxImageBytes: 1_000_000,
	acceptedImageContentTypes: ['image/png', 'image/jpeg', 'image/webp'],
};

vi.mock('~/lib/query/tenant-publish-targets', () => ({
	tenantPublishTargetsApi: {
		publishTargets: { useQuery: () => ({ data: visible }) },
	},
	toTenantPublishTargets: (data: typeof TARGETS) => data,
	toAttachLimits: () => ATTACH,
}));

vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => 'tenant',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { usePublishSelection } from './_use-publish-selection';

describe('usePublishSelection', () => {
	beforeEach(() => {
		visible = TARGETS;
	});

	test('selects every target and shares the strictest image limits', () => {
		const { result } = renderHook(() => usePublishSelection(null));

		expect(result.current.selectedIds).toEqual(['a', 'b']);
		expect(result.current.imageLimits).toEqual({
			maxImages: 2,
			maxImageBytes: 2000,
			acceptedImageContentTypes: ['image/png'],
		});
	});

	test('counters and image caps follow the unchecked targets', () => {
		const { result } = renderHook(() => usePublishSelection(null));

		act(() => result.current.toggle('b', false));

		expect(result.current.destinations.map((d) => d.label)).toEqual(['Wide']);
		expect(result.current.imageLimits?.maxImages).toBe(4);

		act(() => result.current.toggle('a', false));

		// Nothing selected: the picker falls back to the server's attach-time caps.
		expect(result.current.destinations).toEqual([]);
		expect(result.current.imageLimits).toEqual(ATTACH);
	});

	test('after clear nothing is chosen, then choosing one profile selects that one only', () => {
		const { result } = renderHook(() => usePublishSelection(null));

		act(() => result.current.clear());
		expect(result.current.selectedIds).toEqual([]);

		act(() => result.current.toggle('a', true));
		expect(result.current.selectedIds).toEqual(['a']);
	});

	test('a profile chosen for another project is not selected once it is hidden', () => {
		const { result, rerender } = renderHook(() => usePublishSelection(null));

		// Off then on: the choice is now explicit.
		act(() => result.current.toggle('a', false));
		act(() => result.current.toggle('a', true));
		expect(result.current.selectedIds).toEqual(['b', 'a']);

		// The project changes by hand: only 'b' is visible.
		visible = [TARGETS[1]];
		rerender();
		expect(result.current.selectedIds).toEqual(['b']);
	});
});
