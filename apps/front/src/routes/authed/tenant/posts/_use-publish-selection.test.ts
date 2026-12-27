/**
 * @vitest-environment jsdom
 */
// Which profiles are chosen: all visible ones until the person decides, none
// after `clear`, and only the ones chosen again after that.
import { act, renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => 't-1',
}));
vi.mock('~/lib/query/tenant-publish-targets', () => ({
	tenantPublishTargetsApi: {
		publishTargets: { useQuery: () => ({ data: { items: [] } }) },
	},
	toAttachLimits: () => null,
	toTenantPublishTargets: () => [
		{ id: 'a', provider: 'bluesky', label: 'A', limits: null },
		{ id: 'b', provider: 'bluesky', label: 'B', limits: null },
	],
}));

import { usePublishSelection } from './_use-publish-selection';

describe('usePublishSelection', () => {
	test('every visible profile is chosen until the person decides', () => {
		const { result } = renderHook(() => usePublishSelection(null));
		expect(result.current.selectedIds).toEqual(['a', 'b']);
	});

	test('after clear nothing is chosen, then choosing one profile selects that one only', () => {
		const { result } = renderHook(() => usePublishSelection(null));

		act(() => result.current.clear());
		expect(result.current.selectedIds).toEqual([]);

		act(() => result.current.toggle('a', true));
		expect(result.current.selectedIds).toEqual(['a']);
	});
});
