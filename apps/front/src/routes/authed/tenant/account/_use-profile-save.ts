import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateAccountProfileQuery,
	useUpdateAccountProfileMutation,
} from '~/lib/query/tenant-account-profile';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	type AccountProfileValues,
	buildProfileUpdateInput,
	EDITABLE_FIELDS,
} from './_profile-form';

/** Submit handler for the profile form: PATCH the edited fields, then mark them clean and refetch. */
export const useProfileSave = (
	methods: UseFormReturn<AccountProfileValues>,
	tenantId: string | null,
) => {
	const { t } = useTranslation(['account', 'common']);
	const queryClient = useQueryClient();
	const updateProfile = useUpdateAccountProfileMutation();
	const [serverError, setServerError] = useState('');
	const [shouldLogout, setShouldLogout] = useState(false);
	const { dirtyFields, isSubmitting } = methods.formState;

	const onSubmit = methods.handleSubmit(async (values) => {
		const updateInput = tenantId
			? buildProfileUpdateInput(tenantId, values, dirtyFields)
			: null;
		if (!tenantId || !updateInput) {
			return;
		}

		setServerError('');

		try {
			await updateProfile.mutateAsync(updateInput);
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return;
			}

			setServerError(
				getFailureMessage(toApiFailure(error), {
					fallback: t('unknown-error'),
				}),
			);
			await displayLocalMutationFailure(error, t('unknown-error'));
			return;
		}

		// The write is durable — mark only the committed fields clean at their
		// new values so a retry cannot resend already-saved values, then
		// refetch so the header identity block shows the updated profile.
		for (const field of EDITABLE_FIELDS) {
			if (dirtyFields[field]) {
				methods.resetField(field, { defaultValue: values[field] });
			}
		}
		await invalidateAccountProfileQuery(queryClient, tenantId);
		toastLocalMutationResult.success(t('profile-updated-success'));
	});

	return {
		onSubmit,
		serverError,
		shouldLogout,
		isSubmittingForm: isSubmitting || updateProfile.isPending,
	};
};
