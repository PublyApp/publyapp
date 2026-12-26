import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { applyValidationFailure } from '~/lib/forms/apply-validation-failure';
import { toLocalizedFailure } from '~/lib/i18n/localized-failure-message';
import { useFieldErrorTranslator } from '~/lib/i18n/use-field-error-translator';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import { tenantAccountSecurityApi } from '~/lib/query/tenant-account-security';
import { useRefreshOwnSessions } from '~/lib/query/tenant-account-sessions';

import { type ApiFailure } from '@org/shared-ts/lib/api-failure/types';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import type { ChangePasswordValues } from './_password-form';

// The API names its two fields `CurrentPassword` / `NewPassword`.
const API_FIELDS = ['currentPassword', 'newPassword'] as const;

/** Submit handler of the change-password form: send, then reset or place the refusal. */
export const useChangePassword = (
	methods: UseFormReturn<ChangePasswordValues>,
	tenantId: string | null,
) => {
	const { t } = useTranslation(['account', 'common']);
	const translateFieldError = useFieldErrorTranslator();
	const changePassword = tenantAccountSecurityApi.changePassword.useMutation();
	const [shouldLogout, setShouldLogout] = useState(false);
	// The API closes the other sessions on a password change: the list is stale.
	const refreshSessions = useRefreshOwnSessions(tenantId);

	const placeFieldFailure = (failure: ApiFailure): boolean =>
		failure.kind === 'validation' &&
		applyValidationFailure(
			failure,
			API_FIELDS,
			(field, { message }) => {
				// The disabled fieldset dropped focus: focus the refused field once
				// it is enabled again.
				setTimeout(() => methods.setFocus(field), 0);
				methods.setError(field, {
					message,
				});
			},
			translateFieldError,
		);

	const handleFailure = async (error: unknown) => {
		if (shouldLogoutForFailure(error)) {
			setShouldLogout(true);
			return;
		}
		if (!placeFieldFailure(toLocalizedFailure(error))) {
			await displayLocalMutationFailure(error, t('common:an-error-occurred'));
		}
	};

	const onSubmit = methods.handleSubmit(
		async ({ currentPassword, newPassword }) => {
			if (!tenantId) {
				return;
			}
			try {
				await changePassword.mutateAsync({
					tenantId,
					currentPassword,
					newPassword,
				});
			} catch (error) {
				// Drops the sent variables (the password) from the observer.
				changePassword.reset();
				await handleFailure(error);
				return;
			}
			changePassword.reset();
			methods.reset();
			toastLocalMutationResult.success(t('password-changed-success'));
			void refreshSessions();
		},
	);

	return { onSubmit, shouldLogout, isPending: changePassword.isPending };
};
