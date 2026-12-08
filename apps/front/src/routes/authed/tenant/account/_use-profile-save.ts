import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { commitDirtyFields } from '~/lib/forms/dirty-patch';
import { saveDirtyPatch } from '~/lib/forms/save-dirty-patch';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateAccountProfileQuery,
	useUpdateAccountProfileMutation,
} from '~/lib/query/tenant-account-profile';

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

		await saveDirtyPatch({
			send: () => updateProfile.mutateAsync(updateInput),
			fallbackMessage: t('unknown-error'),
			setServerError,
			setShouldLogout,
			onSaved: async () => {
				// Refetch so the header identity block shows the updated profile.
				commitDirtyFields(methods, values, dirtyFields, EDITABLE_FIELDS);
				await invalidateAccountProfileQuery(queryClient, tenantId);
				toastLocalMutationResult.success(t('profile-updated-success'));
			},
		});
	});

	return {
		onSubmit,
		serverError,
		shouldLogout,
		isSubmittingForm: isSubmitting || updateProfile.isPending,
	};
};
