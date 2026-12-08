/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import { useRoleFilterUrlRewrite } from './_invitations-data';
import type { InvitationListSearchParams } from './list-helpers';

type Navigate = Parameters<typeof useRoleFilterUrlRewrite>[0]['navigate'];

const search = {} as InvitationListSearchParams;

describe('useRoleFilterUrlRewrite', () => {
	test('rewrites the URL once the filter values differ from the effective ids', () => {
		const navigate = vi.fn<Navigate>();
		renderHook(() =>
			useRoleFilterUrlRewrite({
				values: ['legacy-name'],
				ids: ['role-1'],
				canRewrite: true,
				search,
				navigate,
			}),
		);

		expect(navigate).toHaveBeenCalledTimes(1);
		expect(navigate).toHaveBeenCalledWith(
			expect.objectContaining({ replace: true }),
		);
	});

	test('a new navigate or search alone never re-fires the rewrite, and the latest navigate is used', () => {
		const first = vi.fn<Navigate>();
		const second = vi.fn<Navigate>();
		const { rerender } = renderHook(
			({ navigate }) =>
				useRoleFilterUrlRewrite({
					values: ['legacy-name'],
					ids: ['role-1'],
					canRewrite: false,
					search,
					navigate,
				}),
			{ initialProps: { navigate: first } },
		);
		expect(first).not.toHaveBeenCalled();

		rerender({ navigate: second });
		expect(first).not.toHaveBeenCalled();
		expect(second).not.toHaveBeenCalled();
	});

	test('does nothing when the values already match the ids', () => {
		const navigate = vi.fn<Navigate>();
		renderHook(() =>
			useRoleFilterUrlRewrite({
				values: ['role-1'],
				ids: ['role-1'],
				canRewrite: true,
				search,
				navigate,
			}),
		);

		expect(navigate).not.toHaveBeenCalled();
	});
});
