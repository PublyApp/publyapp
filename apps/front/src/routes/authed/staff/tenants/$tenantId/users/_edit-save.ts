import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useUpdateStaffTenantUserMutation } from '~/lib/query/staff-tenant-users';
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	buildTenantUserEditPayload,
	type TenantUserEditValues,
} from './_edit-schema';
import { applyTenantUserUpdateFailure } from './_edit-submit-handler';

/** Saves the edit form: the failure goes onto the form (or logs out), a success reads the lists again then leaves. */
export const useSaveTenantUser = ({
	tenantId,
	userId,
	methods,
	onSaved,
}: {
	tenantId: string;
	userId: string;
	methods: UseFormReturn<TenantUserEditValues>;
	onSaved: () => void;
}) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const updateTenantUser = useUpdateStaffTenantUserMutation();
	const [shouldLogout, setShouldLogout] = useState(false);
	const [rootValidationError, setRootValidationError] = useState('');
	const { handleSubmit, formState } = methods;

	const onSubmit = handleSubmit(async (values) => {
		const payload = buildTenantUserEditPayload({
			tenantId,
			userId,
			values,
			dirtyFields: formState.dirtyFields,
		});

		try {
			setRootValidationError('');
			await updateTenantUser.mutateAsync(payload);
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return;
			}

			applyTenantUserUpdateFailure({
				failure: toApiFailure(error),
				fallback: t('tenant-user-update-failed'),
				setError: methods.setError,
				setRootValidationError,
			});
			return;
		}

		await invalidateAllStaffTenantScopes(queryClient);
		onSaved();
	});

	return {
		onSubmit,
		shouldLogout,
		rootValidationError,
		isSaving: formState.isSubmitting || updateTenantUser.isPending,
	};
};
