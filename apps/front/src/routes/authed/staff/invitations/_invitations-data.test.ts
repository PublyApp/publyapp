/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { InvitationListSearchParams } from './list-helpers';

type Navigate = (options: { to: string; replace: boolean }) => void;

const mocks = vi.hoisted(() => ({
	navigate: vi.fn<Navigate>(),
}));

vi.mock('@tanstack/react-router', () => ({
	useNavigate: () => mocks.navigate,
}));

import { useRoleFilterUrlRewrite } from './_invitations-data';

const search = {} as InvitationListSearchParams;

describe('useRoleFilterUrlRewrite', () => {
	beforeEach(() => {
		mocks.navigate.mockReset();
	});

	test('rewrites the URL once the filter values differ from the effective ids', () => {
		renderHook(() =>
			useRoleFilterUrlRewrite({
				values: ['legacy-name'],
				ids: ['role-1'],
				canRewrite: true,
				search,
			}),
		);

		expect(mocks.navigate).toHaveBeenCalledTimes(1);
		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({ replace: true, resetScroll: false }),
		);
	});

	test('a new search object alone never re-fires the rewrite', () => {
		const { rerender } = renderHook(
			({ current }) =>
				useRoleFilterUrlRewrite({
					values: ['legacy-name'],
					ids: ['role-1'],
					canRewrite: false,
					search: current,
				}),
			{ initialProps: { current: search } },
		);

		rerender({ current: {} as InvitationListSearchParams });

		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('does nothing when the values already match the ids', () => {
		renderHook(() =>
			useRoleFilterUrlRewrite({
				values: ['role-1'],
				ids: ['role-1'],
				canRewrite: true,
				search,
			}),
		);

		expect(mocks.navigate).not.toHaveBeenCalled();
	});
});
