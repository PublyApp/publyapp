import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateTenantSettingsGeneralQuery,
	useUpdateTenantSettingsGeneralMutation,
	type TenantSettingsGeneral,
} from '~/lib/query/tenant-settings-general';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	toSettingsGeneralFormValues,
	toSettingsGeneralUpdateInput,
} from './_settings-general-form-values';
import {
	EDITABLE_FIELDS,
	type SettingsGeneralValues,
} from './_settings-general-schema';

type SettingsGeneralForm = UseFormReturn<SettingsGeneralValues>;

/**
 * `useForm` captures defaultValues at first render, when the query is still
 * unresolved, so hydrate exactly once per resolved tenant — never on a
 * background refetch, never over an in-flight edit.
 */
export const useSettingsGeneralHydration = ({
	isSuccess,
	settings,
	tenantId,
	methods,
}: {
	isSuccess: boolean;
	settings: TenantSettingsGeneral | null;
	tenantId: string | null;
	methods: SettingsGeneralForm;
}): void => {
	const hydratedTenantIdRef = useRef<string | null>(null);
	const { reset } = methods;

	useEffect(() => {
		if (!isSuccess || !settings || hydratedTenantIdRef.current === tenantId) {
			return;
		}

		reset(toSettingsGeneralFormValues(settings));
		hydratedTenantIdRef.current = tenantId;
	}, [isSuccess, settings, tenantId, reset]);
};

export const useSettingsGeneralSubmit = ({
	tenantId,
	methods,
	dirtyFields,
	setServerError,
	setShouldLogout,
}: {
	tenantId: string | null;
	methods: SettingsGeneralForm;
	dirtyFields: Partial<Record<(typeof EDITABLE_FIELDS)[number], boolean>>;
	setServerError: (message: string) => void;
	setShouldLogout: (shouldLogout: boolean) => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const queryClient = useQueryClient();
	const updateSettings = useUpdateTenantSettingsGeneralMutation();

	const onSubmit = methods.handleSubmit(async (values) => {
		if (!tenantId) {
			return;
		}

		const updateInput = toSettingsGeneralUpdateInput(
			values,
			dirtyFields,
			tenantId,
		);
		if (Object.keys(updateInput).length <= 1) {
			return;
		}

		setServerError('');
		try {
			await updateSettings.mutateAsync(updateInput);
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
		// new values so a retry cannot resend already-saved values.
		for (const field of EDITABLE_FIELDS) {
			if (dirtyFields[field]) {
				methods.resetField(field, { defaultValue: values[field] });
			}
		}
		await invalidateTenantSettingsGeneralQuery(queryClient, tenantId);
		toastLocalMutationResult.success(t('settings-updated-success'));
	});

	return { onSubmit, isPending: updateSettings.isPending };
};
