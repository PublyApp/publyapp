import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Field, Form, FormActionBar, ShortOnPhone } from '~/components/field';
import { Button } from '~/components/ui/button';
import { applyValidationFailure } from '~/lib/forms/apply-validation-failure';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useFieldErrorTranslator } from '~/lib/i18n/use-field-error-translator';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateGlobalTenantUsers,
	useUpdateGlobalTenantUserIdentityMutation,
} from '~/lib/query/staff-global-tenant-users';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { logger, toLogError } from '@org/shared-ts/lib/logger';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

type IdentityFormValues = { firstName: string; lastName: string };
type Methods = UseFormReturn<IdentityFormValues>;

const IDENTITY_FIELDS = ['firstName', 'lastName'] as const;

/** Hydrate once per user, never over an in-progress edit. */
export const useHydrateIdentity = ({
	methods,
	userId,
	user,
	isSuccess,
}: {
	methods: Methods;
	userId: string;
	user: { firstName: string | null; lastName: string | null } | null;
	isSuccess: boolean;
}) => {
	const { reset, formState } = methods;
	const hydratedUserIdRef = useRef<string | null>(null);
	useEffect(() => {
		if (!user || !isSuccess) {
			return;
		}

		if (hydratedUserIdRef.current === userId && formState.isDirty) {
			return;
		}

		reset({ firstName: user.firstName ?? '', lastName: user.lastName ?? '' });
		hydratedUserIdRef.current = userId;
	}, [user, userId, isSuccess, formState.isDirty, reset]);
};

export const useIdentitySubmit = (methods: Methods, userId: string) => {
	const { t } = useTranslation('common');
	const translateFieldError = useFieldErrorTranslator();
	const queryClient = useQueryClient();
	const updateIdentity = useUpdateGlobalTenantUserIdentityMutation();
	const [shouldLogout, setShouldLogout] = useState(false);
	// Saved-flag as STATE (not a ref): `useBlocker`'s shouldBlockFn runs while
	// the component renders, and react-doctor forbids ref reads there. The
	// flag flips only on a successful submit, so the extra render it causes
	// is harmless.
	const [hasSaved, setHasSaved] = useState(false);

	const handleFailure = async (error: unknown) => {
		if (shouldLogoutForFailure(error)) {
			setShouldLogout(true);
			return;
		}

		const failure = toApiFailure(error);
		if (failure.kind === 'validation') {
			const mapped = applyValidationFailure(
				failure,
				IDENTITY_FIELDS,
				methods.setError,
				translateFieldError,
			);
			if (!mapped) {
				methods.setError('root', {
					message: getLocalizedFailureMessage(failure, {
						fallback: t('an-error-occurred'),
					}),
				});
			}
			return;
		}

		await displayLocalMutationFailure(error, t('an-error-occurred'));
	};

	const onSubmit = methods.handleSubmit(async (values) => {
		methods.setError('root', {});
		const firstName = values.firstName.trim();
		const lastName = values.lastName.trim();

		try {
			await updateIdentity.mutateAsync({ userId, firstName, lastName });
		} catch (error) {
			await handleFailure(error);
			return;
		}

		setHasSaved(true);
		methods.reset({ firstName, lastName }, { keepValues: true });

		try {
			await invalidateGlobalTenantUsers(queryClient);
		} catch (invalidationError) {
			logger.warn('Global tenant-user invalidation failed', {
				error: toLogError(invalidationError),
			});
		}

		toastLocalMutationResult.success(t('tenant-user-updated-success'));
	});

	return {
		onSubmit,
		hasSaved,
		shouldLogout,
		isPending: updateIdentity.isPending,
	};
};

export const IdentityForm = ({
	methods,
	onSubmit,
	isPending,
	email,
}: {
	methods: Methods;
	onSubmit: () => void;
	isPending: boolean;
	email: string;
}) => {
	const { t } = useTranslation('common');

	return (
		<Form methods={methods} onSubmit={onSubmit}>
			<div className="rounded-[var(--publy-radius-card)] border border-[var(--publy-row-border)] bg-[var(--publy-surface-raised)] p-5">
				<h2 className="text-sm font-medium text-foreground">{t('metadata')}</h2>
				<div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
					<Field.Text
						name="firstName"
						label={t('firstname')}
						isDisabled={isPending}
					/>
					<Field.Text
						name="lastName"
						label={t('lastname')}
						isDisabled={isPending}
					/>
				</div>
				<p className="mt-4 text-[13px] text-muted-foreground">
					{t('email-address')}: {email}
				</p>
			</div>

			<FormActionBar>
				<Button type="submit" loading={isPending}>
					<ShortOnPhone short={t('save-short')}>
						{t('save-changes')}
					</ShortOnPhone>
				</Button>
			</FormActionBar>
		</Form>
	);
};
