import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
	getLocalizedFailureMessage,
	toLocalizedFailure,
} from '~/lib/i18n/localized-failure-message';
import {
	STAFF_TENANT_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import {
	invalidateStaffTenants,
	useUpdateStaffTenantMutation,
} from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import type { TranslateFn } from '../_tenant-form-shared';
import {
	buildTenantUpdatePayload,
	planTenantEditFieldErrors,
} from './_tenantId-edit-submit';
import type { EditTenantFormValues } from './_tenantId-edit-types';

/** Maps a validation failure from the API onto the form's field errors. */
const applyServerFailure = (
	methods: UseFormReturn<EditTenantFormValues>,
	t: TranslateFn,
	error: unknown,
) => {
	const failure = toLocalizedFailure(error);
	if (failure.kind !== 'validation') {
		return;
	}
	const plan = planTenantEditFieldErrors(
		failure.fieldErrors,
		getLocalizedFailureMessage(failure, {
			fallback: t('tenant-update-failed'),
		}),
	);
	for (const fieldError of plan.fieldErrors) {
		methods.setError(fieldError.field, {
			type: 'server',
			message: fieldError.message,
		});
	}
	if (plan.rootMessage !== null) {
		methods.setError('root.server', {
			type: 'server',
			message: plan.rootMessage,
		});
	}
};

/** Saves the edit form of an organisation. `isLocked` is true for a viewer who may not update: the fields stay read only. */
export const useSaveTenant = ({
	tenantId,
	methods,
	onSaved,
}: {
	tenantId: string;
	methods: UseFormReturn<EditTenantFormValues>;
	onSaved: () => void;
}) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const updateTenant = useUpdateStaffTenantMutation();
	const mayEdit = useStaffRights().can(STAFF_TENANT_PERMISSION.update);
	const [shouldLogout, setShouldLogout] = useState(false);
	const { handleSubmit, formState } = methods;

	const onSubmit = handleSubmit(async (values) => {
		const payload = buildTenantUpdatePayload({
			tenantId,
			values,
			dirtyFields: formState.dirtyFields,
		});

		try {
			methods.clearErrors('root.server');
			await updateTenant.mutateAsync(payload);
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return;
			}

			applyServerFailure(methods, t, error);
			return;
		}

		await invalidateStaffTenants(queryClient);
		onSaved();
	});

	return {
		onSubmit,
		shouldLogout,
		isPending: formState.isSubmitting || updateTenant.isPending,
		isLocked: !mayEdit,
	};
};
