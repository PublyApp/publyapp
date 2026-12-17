import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { commitDirtyFields } from '~/lib/forms/dirty-patch';
import { saveDirtyPatch } from '~/lib/forms/save-dirty-patch';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateTenantSettingsGeneralQuery,
	useUpdateTenantSettingsGeneralMutation,
	type TenantSettingsGeneral,
} from '~/lib/query/tenant-settings-general';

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

		await saveDirtyPatch({
			send: () => updateSettings.mutateAsync(updateInput),
			fallbackMessage: t('unknown-error'),
			setServerError,
			setShouldLogout,
			onSaved: async () => {
				commitDirtyFields(methods, values, dirtyFields, EDITABLE_FIELDS);
				await invalidateTenantSettingsGeneralQuery(queryClient, tenantId);
				toastLocalMutationResult.success(t('settings-updated-success'));
			},
		});
	});

	return { onSubmit, isPending: updateSettings.isPending };
};
