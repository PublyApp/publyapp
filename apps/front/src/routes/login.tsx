import { zodResolver } from '@hookform/resolvers/zod';
import {
	IconAlertCircle,
	IconCircleCheck,
	IconClockExclamation,
	IconLock,
} from '@tabler/icons-react';
import {
	Link,
	useLocation,
	useNavigate,
	useRouter,
	createFileRoute,
} from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useMemo, useState } from 'react';
import { useForm, type UseFormSetError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { AuthAlert } from '~/components/auth/auth-alert';
import { AuthFormHeader } from '~/components/auth/auth-form-header';
import { AuthTextField } from '~/components/auth/auth-text-field';
import { PasswordField } from '~/components/auth/password-field';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { OfflineView } from '~/components/error-views/OfflineView';
import { View403 } from '~/components/error-views/View403';
import { View404 } from '~/components/error-views/View404';
import { Button } from '~/components/ui/button';
import { buttonVariants } from '~/components/ui/button.variants';
import { isProblemStatus } from '~/lib/api-failure/problem-status';
import { redirectAuthenticatedUserAwayFromAuthPage } from '~/lib/auth/auth-route-guard';
import {
	applyValidationFailure,
	type TranslateFieldError,
} from '~/lib/forms/apply-validation-failure';
import { useHydrated } from '~/lib/hooks/use-hydrated';
import { useOnline } from '~/lib/hooks/use-online';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useFieldErrorTranslator } from '~/lib/i18n/use-field-error-translator';
import { completeLoginRedirect, login } from '~/lib/server/session-actions';
import {
	AUTH_SYNC_CHANNEL,
	postBroadcast,
} from '~/lib/tab-sync/broadcast-sync';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { queryParamKey, queryParamValue } from '@org/shared-ts/lib/constants';
import {
	getSafeSearchRedirect,
	isAllowedRedirectPath,
	resolveRouteRedirect,
} from '@org/shared-ts/lib/safe-redirect-path';
import { getEmailLookupFieldSchemaWithMessage } from '@org/shared-ts/validations/auth.validations';

type LoginFormValues = {
	email: string;
	password: string;
};

type Translate = (key: string) => string;

const getLoginFormSchema = (t: Translate) =>
	z.object({
		email: getEmailLookupFieldSchemaWithMessage(
			z,
			t('enter-valid-email-address'),
		),
		password: z.string().min(1, t('password-is-required')),
	});

const isSessionExpiredFromSearch = (search: string): boolean => {
	const params = new URLSearchParams(search);
	return (
		params.get(queryParamKey.login_page.redirect_cause) ===
		queryParamValue.login_page.redirect_cause.invalid_session
	);
};

const isPasswordResetSuccessFromSearch = (search: string): boolean => {
	const params = new URLSearchParams(search);
	return (
		params.get(queryParamKey.login_page.redirect_cause) ===
		queryParamValue.login_page.redirect_cause.password_reset_success
	);
};

/** An invitation link's "Sign in to continue" CTA hands the invited email
 * through so the user doesn't have to retype an address the app already
 * knows (see F4). */
const getPrefilledEmailFromSearch = (search: string): string => {
	const params = new URLSearchParams(search);
	return params.get(queryParamKey.login_page.email) ?? '';
};

const getFailureStatus = (error: unknown): number | undefined => {
	const failure = toApiFailure(error);
	if (failure.kind === 'problem') {
		return failure.status;
	}

	return undefined;
};

type LoginFailureHandlers = {
	messages: {
		invalidCredentials: string;
		enterValidCredentials: string;
		signInFailed: string;
	};
	translateFieldError: TranslateFieldError;
	setError: UseFormSetError<LoginFormValues>;
	setErrorMessage: (message: string) => void;
	setShowForbidden: (show: boolean) => void;
	setInvalidCredentialsMessage: (message: string) => void;
};

const handleLoginFailure = (error: unknown, handlers: LoginFailureHandlers) => {
	const { messages } = handlers;
	const failure = toApiFailure(error);

	if (isProblemStatus(failure, 401)) {
		handlers.setInvalidCredentialsMessage(
			getLocalizedFailureMessage(failure, {
				fallback: messages.invalidCredentials,
			}),
		);
		return;
	}

	if (isProblemStatus(failure, 403)) {
		handlers.setShowForbidden(true);
		return;
	}

	if (failure.kind === 'validation') {
		const mappedToField = applyValidationFailure(
			failure,
			['email', 'password'] as const,
			handlers.setError,
			handlers.translateFieldError,
		);
		if (!mappedToField) {
			handlers.setError('email', {
				message: getLocalizedFailureMessage(failure, {
					fallback: messages.enterValidCredentials,
				}),
			});
		}
		return;
	}

	handlers.setErrorMessage(
		getLocalizedFailureMessage(failure, {
			fallback: messages.signInFailed,
		}),
	);
};

const LoginRoute = () => {
	const navigate = useNavigate();
	const location = useLocation();
	const { t } = useTranslation(['auth', 'common']);
	const translateFieldError = useFieldErrorTranslator();
	const [showForbidden, setShowForbidden] = useState(false);
	const [errorMessage, setErrorMessage] = useState('');
	const [invalidCredentialsMessage, setInvalidCredentialsMessage] =
		useState('');
	const isMounted = useHydrated();

	const loginAction = useServerFn(login);
	const completeRedirect = useServerFn(completeLoginRedirect);
	const search = location.searchStr ?? '';
	const isSessionExpired = isSessionExpiredFromSearch(search);
	const isPasswordResetSuccess = isPasswordResetSuccessFromSearch(search);

	const loginFormSchema = useMemo(() => getLoginFormSchema(t), [t]);

	const {
		register,
		handleSubmit,
		setError,
		formState: { isSubmitting, errors },
	} = useForm<LoginFormValues>({
		resolver: zodResolver(loginFormSchema),
		defaultValues: {
			email: getPrefilledEmailFromSearch(search),
			password: '',
		},
	});

	const onSubmit = async (values: LoginFormValues) => {
		setShowForbidden(false);
		setErrorMessage('');
		setInvalidCredentialsMessage('');

		try {
			const { sessionExpiresAt } = await loginAction({
				data: {
					email: values.email,
					password: values.password,
				},
			});

			const redirect = await completeRedirect({
				data: { sessionExpiresAt },
			});
			const requested = getSafeSearchRedirect(search);
			const finalTarget = isAllowedRedirectPath(requested, redirect.targetPath)
				? requested
				: redirect.targetPath;
			const resolvedTarget = resolveRouteRedirect(finalTarget);

			postBroadcast(AUTH_SYNC_CHANNEL, { type: 'login' });
			await navigate({
				to: resolvedTarget,
				replace: true,
			});
		} catch (error) {
			handleLoginFailure(error, {
				messages: {
					invalidCredentials: t('invalid-credentials-description'),
					enterValidCredentials: t('enter-valid-email-and-password'),
					signInFailed: t('sign-in-failed-check-credentials'),
				},
				translateFieldError,
				setError,
				setErrorMessage,
				setShowForbidden,
				setInvalidCredentialsMessage,
			});
		}
	};

	if (showForbidden) {
		return <View403 />;
	}

	const isDisabled = !isMounted || isSubmitting;
	const passwordFieldErrorMessage = errors.password?.message;
	const isPasswordInvalid = Boolean(
		passwordFieldErrorMessage || invalidCredentialsMessage,
	);

	return (
		<div className="space-y-6">
			{isSessionExpired ? (
				<AuthAlert
					tone="amber"
					icon={<IconClockExclamation aria-hidden="true" />}
					testId="auth-session-expired-alert"
				>
					{t('session-expired-notice')}
				</AuthAlert>
			) : null}

			{isPasswordResetSuccess ? (
				<AuthAlert
					tone="success"
					icon={<IconCircleCheck aria-hidden="true" />}
					testId="auth-password-reset-success-alert"
				>
					{t('password-reset-success')}
				</AuthAlert>
			) : null}

			<AuthFormHeader
				title={isSessionExpired ? t('welcome-back') : t('common:sign-in')}
				secondary={
					isSessionExpired ? (
						t('sign-in-to-pick-up-where-you-left-off')
					) : (
						<>
							{t('no-account-yet')}{' '}
							<Link
								to="/signup"
								className="font-medium text-foreground underline underline-offset-2 transition-colors hover:text-(--publy-primary-foreground)"
							>
								{t('create-one')}
							</Link>
						</>
					)
				}
			/>

			<form
				onSubmit={handleSubmit(onSubmit)}
				className="space-y-4"
				noValidate
				data-testid="auth-login-form"
			>
				<fieldset disabled={isDisabled} className="m-0 space-y-4 border-0 p-0">
					{invalidCredentialsMessage ? (
						<AuthAlert
							tone="danger"
							icon={<IconAlertCircle aria-hidden="true" />}
							testId="auth-invalid-credentials-alert"
						>
							{invalidCredentialsMessage}
						</AuthAlert>
					) : null}

					<AuthTextField
						{...register('email')}
						id="login-email"
						label={t('common:email-address')}
						type="text"
						inputMode="email"
						autoCapitalize="off"
						autoCorrect="off"
						spellCheck={false}
						placeholder={t('common:email-placeholder')}
						autoComplete="email"
						error={errors.email?.message}
					/>

					<PasswordField
						id="login-password"
						label={t('common:password')}
						register={register('password')}
						placeholder={t('enter-your-password')}
						required
						invalid={isPasswordInvalid}
						autoComplete="current-password"
						labelAdornment={
							<Link
								to="/reset-password"
								className="text-xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
							>
								{t('forgot-password')}?
							</Link>
						}
					/>
					{passwordFieldErrorMessage ? (
						<p className="text-xs text-destructive">
							{passwordFieldErrorMessage}
						</p>
					) : null}

					{errorMessage ? (
						<AuthAlert
							tone="danger"
							icon={<IconAlertCircle aria-hidden="true" />}
							testId="auth-login-error-alert"
						>
							{errorMessage}
						</AuthAlert>
					) : null}

					<Button
						type="submit"
						variant="default"
						disabled={isDisabled}
						loading={isSubmitting}
						className="h-12 w-full text-sm lg:h-11"
					>
						{t('common:sign-in')}
					</Button>
				</fieldset>
			</form>
		</div>
	);
};

const LoginErrorBoundary = ({
	error,
	reset,
}: {
	error: unknown;
	reset: () => void;
}) => {
	const router = useRouter();
	const { t } = useTranslation(['auth', 'common']);
	const online = useOnline();
	const routeStatus = getFailureStatus(error);

	if (!online) {
		return <OfflineView reset={reset} embedded={false} />;
	}

	if (routeStatus === 401) {
		return (
			<AppErrorView
				icon={IconLock}
				code={t('common:error-401-code')}
				title={t('common:authentication-required')}
				description={t('login-request-unauthorized-description')}
				testId="auth-401-view"
				actions={
					<Link to="/login" className={buttonVariants({ variant: 'default' })}>
						{t('common:back-to-login')}
					</Link>
				}
			/>
		);
	}

	if (routeStatus === 403) {
		return <View403 />;
	}

	if (routeStatus === 404) {
		return <View404 />;
	}

	const retry = () => {
		reset();
		void router.invalidate();
	};

	return (
		<AppErrorView
			icon={IconAlertCircle}
			code={t('common:error-500-code')}
			title={t('common:something-went-wrong')}
			description={t('sign-in-could-not-be-completed')}
			onRetry={retry}
		/>
	);
};

export const Route = createFileRoute('/login')({
	beforeLoad: redirectAuthenticatedUserAwayFromAuthPage,
	staticData: {
		i18nNamespaces: ['auth'],
		crumbs: 'shell',
		titleKey: 'sign-in',
	},
	component: LoginRoute,
	errorComponent: LoginErrorBoundary,
});
