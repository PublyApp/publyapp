import { zodResolver } from '@hookform/resolvers/zod';
import {
	IconAlertCircle,
	IconArrowLeft,
	IconInfoCircle,
} from '@tabler/icons-react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useMemo, useState } from 'react';
import {
	type FieldErrors,
	useForm,
	type UseFormRegister,
} from 'react-hook-form';
import { Trans, useTranslation } from 'react-i18next';
import { AuthAlert } from '~/components/auth/auth-alert';
import { AuthFormHeader } from '~/components/auth/auth-form-header';
import { EmailSentConfirmation } from '~/components/auth/email-sent-confirmation';
import { PasswordField } from '~/components/auth/password-field';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { isProblemStatus } from '~/lib/api-failure/problem-status';
import {
	applyValidationFailure,
	type TranslateFieldError,
} from '~/lib/forms/apply-validation-failure';
import { useHydrated } from '~/lib/hooks/use-hydrated';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useFieldErrorTranslator } from '~/lib/i18n/use-field-error-translator';
import { requestPasswordReset, resetPassword } from '~/lib/server/auth-actions';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { PASSWORD_MIN_LENGTH } from '@org/shared-ts/lib/auth-password-policy';

import {
	getRequestFormSchema,
	getSetNewPasswordFormSchema,
	type RequestFormValues,
	type SetNewPasswordFormValues,
} from './_reset-password-form-schemas';
import { ResetPasswordSuccess } from './_reset-password-success';

export const ResetPasswordRequestForm = () => {
	const { t } = useTranslation(['auth', 'common']);
	const [submitted, setSubmitted] = useState(false);
	const [errorMessage, setErrorMessage] = useState('');
	const isHydrated = useHydrated();
	const requestPasswordResetAction = useServerFn(requestPasswordReset);
	const formSchema = useMemo(() => getRequestFormSchema(t), [t]);

	const {
		register,
		handleSubmit,
		getValues,
		formState: { isSubmitting, errors },
	} = useForm<RequestFormValues>({
		resolver: zodResolver(formSchema),
		defaultValues: { email: '' },
	});

	if (submitted) {
		const email = getValues('email');
		return (
			<EmailSentConfirmation
				title={t('reset-link-sent-title')}
				description={
					<Trans
						i18nKey="reset-link-sent-description"
						ns="auth"
						values={{ email }}
						components={{ strong: <strong className="text-foreground" /> }}
					/>
				}
				testId="reset-password-request-sent"
			/>
		);
	}

	const onSubmit = async (values: RequestFormValues) => {
		setErrorMessage('');

		try {
			await requestPasswordResetAction({ data: { email: values.email } });
			setSubmitted(true);
		} catch (error) {
			const failure = toApiFailure(error);
			setErrorMessage(
				getLocalizedFailureMessage(failure, {
					fallback: t('common:an-error-occurred'),
				}),
			);
		}
	};

	return (
		<div className="space-y-6">
			<AuthFormHeader title={t('reset-your-password')} />
			<p className="-mt-4 text-sm text-muted-foreground">
				{t('reset-password-request-description')}
			</p>

			<form
				onSubmit={handleSubmit(onSubmit)}
				method="post"
				className="space-y-4"
				noValidate
				data-testid="reset-password-request-form"
			>
				<fieldset
					disabled={!isHydrated || isSubmitting}
					className="m-0 space-y-4 border-0 p-0"
				>
					{errorMessage ? (
						<AuthAlert
							tone="danger"
							icon={<IconAlertCircle aria-hidden="true" />}
							testId="reset-password-request-error-alert"
						>
							{errorMessage}
						</AuthAlert>
					) : null}

					<div className="space-y-1.5">
						<label
							htmlFor="reset-password-email"
							className="text-[13px] font-medium text-foreground"
						>
							{t('common:email-address')}
						</label>
						<Input
							{...register('email')}
							id="reset-password-email"
							required
							type="text"
							inputMode="email"
							autoCapitalize="off"
							autoCorrect="off"
							spellCheck={false}
							placeholder={t('common:email-placeholder')}
							aria-invalid={Boolean(errors.email?.message) || undefined}
							autoComplete="email"
						/>
						{errors.email?.message ? (
							<p className="text-xs text-destructive">{errors.email.message}</p>
						) : null}
					</div>

					<Button
						type="submit"
						variant="default"
						disabled={!isHydrated || isSubmitting}
						loading={isSubmitting}
						className="h-12 w-full text-sm lg:h-11"
					>
						{t('send-reset-link')}
					</Button>
				</fieldset>
			</form>

			<div className="text-center">
				<Link
					to="/login"
					className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
				>
					<IconArrowLeft aria-hidden="true" className="size-3.5" />
					{t('back-to-sign-in')}
				</Link>
			</div>
		</div>
	);
};

type SetNewPasswordFailureHandlers = {
	fallbackMessage: string;
	onInvalidToken: () => void;
	setFieldError: (
		field: keyof SetNewPasswordFormValues,
		error: { message: string },
	) => void;
	setErrorMessage: (message: string) => void;
	translateFieldError: TranslateFieldError;
};

const SET_NEW_PASSWORD_FIELDS: Array<keyof SetNewPasswordFormValues> = [
	'newPassword',
	'confirmPassword',
];

const handleSetNewPasswordFailure = (
	error: unknown,
	handlers: SetNewPasswordFailureHandlers,
) => {
	const failure = toApiFailure(error);
	if (isProblemStatus(failure, 400)) {
		handlers.onInvalidToken();
		return;
	}

	const mappedToField = applyValidationFailure(
		failure,
		SET_NEW_PASSWORD_FIELDS,
		handlers.setFieldError,
		handlers.translateFieldError,
	);
	if (!mappedToField) {
		handlers.setErrorMessage(
			getLocalizedFailureMessage(failure, {
				fallback: handlers.fallbackMessage,
			}),
		);
	}
};

const FieldError = ({ message }: { message?: string }) =>
	message ? <p className="text-xs text-destructive">{message}</p> : null;

const NewPasswordFields = ({
	register,
	errors,
}: {
	register: UseFormRegister<SetNewPasswordFormValues>;
	errors: FieldErrors<SetNewPasswordFormValues>;
}) => {
	const { t } = useTranslation('auth');
	return (
		<>
			<div>
				<PasswordField
					id="reset-password-new-password"
					label={t('new-password')}
					register={register('newPassword')}
					required
					invalid={Boolean(errors.newPassword?.message)}
					autoComplete="new-password"
				/>
				<p className="mt-1.5 text-xs text-muted-foreground">
					{t('password-min-length-hint-n', {
						characters: PASSWORD_MIN_LENGTH,
					})}
				</p>
				<FieldError message={errors.newPassword?.message} />
			</div>

			<div>
				<PasswordField
					id="reset-password-confirm-password"
					label={t('confirm-password')}
					register={register('confirmPassword')}
					required
					invalid={Boolean(errors.confirmPassword?.message)}
					autoComplete="new-password"
				/>
				<FieldError message={errors.confirmPassword?.message} />
			</div>
		</>
	);
};

export const SetNewPasswordForm = ({
	id,
	token,
	email,
	fromEmailVerification,
	onInvalidToken,
}: {
	id: string;
	token: string;
	email: string;
	fromEmailVerification: boolean;
	onInvalidToken: () => void;
}) => {
	const { t } = useTranslation(['auth', 'common']);
	const translateFieldError = useFieldErrorTranslator();
	const [success, setSuccess] = useState(false);
	const [errorMessage, setErrorMessage] = useState('');
	const isHydrated = useHydrated();
	const resetPasswordAction = useServerFn(resetPassword);
	const formSchema = useMemo(() => getSetNewPasswordFormSchema(t), [t]);

	const {
		register,
		handleSubmit,
		setError,
		formState: { isSubmitting, errors },
	} = useForm<SetNewPasswordFormValues>({
		resolver: zodResolver(formSchema),
		defaultValues: { newPassword: '', confirmPassword: '' },
	});

	if (success) {
		return <ResetPasswordSuccess />;
	}

	const onSubmit = async (values: SetNewPasswordFormValues) => {
		setErrorMessage('');

		try {
			await resetPasswordAction({
				data: {
					id,
					token,
					newPassword: values.newPassword,
					confirmPassword: values.confirmPassword,
				},
			});
			setSuccess(true);
		} catch (error) {
			handleSetNewPasswordFailure(error, {
				fallbackMessage: t('common:an-error-occurred'),
				onInvalidToken,
				setFieldError: setError,
				setErrorMessage,
				translateFieldError,
			});
		}
	};

	const isDisabled = !isHydrated || isSubmitting;

	return (
		<div className="space-y-6">
			<AuthFormHeader title={t('set-a-new-password')} />
			<p className="-mt-4 text-sm text-muted-foreground">
				<Trans
					i18nKey="reset-password-description"
					ns="auth"
					values={{ email }}
					components={{ strong: <strong className="text-foreground" /> }}
				/>
			</p>

			{fromEmailVerification ? (
				<AuthAlert
					tone="amber"
					icon={<IconInfoCircle aria-hidden="true" />}
					testId="reset-password-email-verified-alert"
				>
					{t('email-verification-success')}
				</AuthAlert>
			) : null}

			<form
				onSubmit={handleSubmit(onSubmit)}
				method="post"
				className="space-y-4"
				data-testid="reset-password-set-new-form"
			>
				<fieldset disabled={isDisabled} className="m-0 space-y-4 border-0 p-0">
					{errorMessage ? (
						<AuthAlert
							tone="danger"
							icon={<IconAlertCircle aria-hidden="true" />}
							testId="reset-password-set-new-error-alert"
						>
							{errorMessage}
						</AuthAlert>
					) : null}

					<NewPasswordFields register={register} errors={errors} />

					<Button
						type="submit"
						variant="default"
						disabled={isDisabled}
						loading={isSubmitting}
						className="h-12 w-full text-sm lg:h-11"
					>
						{t('reset-password')}
					</Button>
				</fieldset>
			</form>
		</div>
	);
};
