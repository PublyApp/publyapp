/** @vitest-environment jsdom */
import { QueryClient } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import {
	useFrenchBrowserI18n,
	useNoBrowserI18n,
} from '~/test-helpers/use-french-browser-i18n';

import type { StaffUserEditValues } from './_edit-schema';

const mocks = vi.hoisted(() => ({
	toastError: vi.fn<(typeof toastLocalMutationResult)['error']>(),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
	toastLocalMutationResult: {
		success: vi.fn<() => void>(),
		error: mocks.toastError,
	},
}));

vi.mock('~/lib/query/staff-users', () => ({
	invalidateStaffUsers: vi.fn<() => Promise<void>>().mockResolvedValue(),
}));

import { submitStaffUserEdit } from './_edit-submit-handler';

const values: StaffUserEditValues = {
	firstName: 'Rui',
	lastName: 'Lima',
	avatarUrl: '',
	email: 'rui@example.com',
	status: 'Active',
	roleIds: ['role-1'],
};

describe('submitStaffUserEdit refusals in French', () => {
	beforeEach(() => {
		useFrenchBrowserI18n();
	});

	afterEach(() => {
		useNoBrowserI18n();
	});

	test('a refused role change after a saved name says the screen sentence, never the API text', async () => {
		const methods = renderHook(() =>
			useForm<StaffUserEditValues>({ defaultValues: values }),
		).result.current;
		const setServerError = vi.fn<(message: string) => void>();

		await submitStaffUserEdit({
			userId: 'user-1',
			values,
			dirtyFields: { firstName: true, roleIds: true },
			methods,
			updateStaffUserAsync: vi
				.fn<() => Promise<undefined>>()
				.mockResolvedValue(undefined),
			updateStaffUserRolesAsync: vi
				.fn<() => Promise<undefined>>()
				.mockRejectedValue({
					status: 422,
					responseStatusCode: 422,
					title: 'Unprocessable',
					detail: 'Roles are locked upstream',
				}),
			queryClient: new QueryClient(),
			setShouldLogout: vi.fn<(value: boolean) => void>(),
			setServerError,
			t: (key, options) => `${key}|${JSON.stringify(options?.reason ?? '')}`,
		});

		expect(setServerError).toHaveBeenLastCalledWith(
			expect.stringContaining('|"staff-users:unknown-error"'),
		);
		expect(mocks.toastError).toHaveBeenCalledOnce();
		expect(JSON.stringify(setServerError.mock.calls)).not.toContain(
			'Roles are locked upstream',
		);
	});
});
