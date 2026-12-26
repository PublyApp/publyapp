/**
 * @vitest-environment jsdom
 */
// #2659: a server field error on the staff identity form reads in the viewer's
// language (the API sends a code, the front translates it), against the REAL
// shipped bundles.
import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	mutateAsync: vi.fn<() => Promise<Record<string, never>>>(),
}));

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('~/lib/query/staff-global-tenant-users', () => ({
	invalidateGlobalTenantUsers: vi.fn<() => Promise<void>>(),
	useUpdateGlobalTenantUserIdentityMutation: () => ({
		mutateAsync: mocks.mutateAsync,
		isPending: false,
	}),
}));
vi.unmock('react-i18next');
import resourceFR from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';

import { useIdentitySubmit } from './_identity-edit-parts';

describe('useIdentitySubmit', () => {
	test('shows a server length error in French from its code', async () => {
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			errors: { FirstName: ['FirstName must be at most 128 characters long'] },
			errorCodes: {
				FirstName: [{ code: 'max_length', params: { max: '128' } }],
			},
		});
		const i18n = createI18nFromResources('fr', ['common', 'validation'], {
			fr: { common: resourceFR.common, validation: resourceFR.validation },
		});
		const wrapper = ({ children }: { children: ReactNode }) =>
			createElement(I18nextProvider, { i18n }, children);

		const { result } = renderHook(
			() => {
				const methods = useForm({
					defaultValues: { firstName: 'Mara', lastName: 'Okonkwo' },
				});
				return {
					methods,
					errors: methods.formState.errors,
					submit: useIdentitySubmit(methods, 'user-1'),
				};
			},
			{ wrapper },
		);
		await act(async () => {
			await result.current.submit.onSubmit();
		});

		expect(result.current.errors.firstName?.message).toBe(
			'128 caractères au maximum.',
		);
	});

	test('the form counts as unsaved only while it differs from the last saved values', async () => {
		mocks.mutateAsync.mockResolvedValue({});
		const { result } = renderHook(() => {
			const methods = useForm({
				defaultValues: { firstName: 'Mara', lastName: 'Okonkwo' },
			});
			const submit = useIdentitySubmit(methods, 'user-1');
			return { methods, isDirty: methods.formState.isDirty, submit };
		});
		const type = (value: string) =>
			act(() => {
				result.current.methods.setValue('firstName', value, {
					shouldDirty: true,
				});
			});

		expect(result.current.isDirty).toBe(false);
		type('Mara Edited');
		expect(result.current.isDirty).toBe(true);
		type('Mara');
		expect(result.current.isDirty).toBe(false);

		type('Mara Edited');
		await act(async () => {
			await result.current.submit.onSubmit();
		});
		expect(result.current.isDirty).toBe(false);

		type('Mara Again');
		expect(result.current.isDirty).toBe(true);
	});
});
