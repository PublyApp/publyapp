import { IconCheck, IconCircle, IconInfoCircle } from '@tabler/icons-react';
import type { BaseSyntheticEvent } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { AuthAlert } from '~/components/auth/auth-alert';
import { PasswordField } from '~/components/auth/password-field';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { cn } from '~/lib/utils';

import { PASSWORD_MIN_LENGTH } from '@org/shared-ts/lib/auth-password-policy';

import type { ChangePasswordValues } from './_password-form';

const FieldError = ({ message }: { message?: string }) =>
	message ? (
		<p role="alert" className="mt-1.5 text-xs text-destructive">
			{message}
		</p>
	) : null;

/** The live « 12 characters minimum » line: length only, like the API's rule. */
const MinLengthHint = ({ length }: { length: number }) => {
	const { t } = useTranslation('account');
	const isMet = length >= PASSWORD_MIN_LENGTH;
	const Icon = isMet ? IconCheck : IconCircle;

	return (
		<p
			data-testid="password-min-length-hint"
			data-met={isMet}
			className={cn(
				'mt-1.5 flex items-center gap-1.5 text-xs',
				isMet ? 'text-(--publy-alert-success-text)' : 'text-muted-foreground',
			)}
		>
			<Icon aria-hidden="true" className="size-3.5" />
			{t('password-min-length-hint', { characters: PASSWORD_MIN_LENGTH })}
		</p>
	);
};

export const ChangePasswordCard = ({
	methods,
	onSubmit,
	isPending,
}: {
	methods: UseFormReturn<ChangePasswordValues>;
	onSubmit: (event?: BaseSyntheticEvent) => Promise<void>;
	isPending: boolean;
}) => {
	const { t } = useTranslation('account');
	const { register, watch, formState } = methods;
	const { errors } = formState;

	return (
		<Card>
			<CardHeader>
				<CardTitle>{t('change-password')}</CardTitle>
			</CardHeader>
			<CardContent>
				<form
					onSubmit={onSubmit}
					noValidate
					className="space-y-4"
					data-testid="tenant-account-password-form"
				>
					<fieldset
						disabled={isPending}
						className="m-0 max-w-md space-y-4 border-0 p-0"
					>
						<div>
							<PasswordField
								id="account-current-password"
								label={t('current-password')}
								register={register('currentPassword')}
								invalid={Boolean(errors.currentPassword)}
								autoComplete="current-password"
							/>
							<FieldError message={errors.currentPassword?.message} />
						</div>
						<div>
							<PasswordField
								id="account-new-password"
								label={t('new-password')}
								register={register('newPassword')}
								invalid={Boolean(errors.newPassword)}
								autoComplete="new-password"
							/>
							<MinLengthHint length={watch('newPassword').length} />
							<FieldError message={errors.newPassword?.message} />
						</div>
						<div>
							<PasswordField
								id="account-confirm-password"
								label={t('confirm-new-password')}
								register={register('confirmPassword')}
								invalid={Boolean(errors.confirmPassword)}
								autoComplete="new-password"
							/>
							<FieldError message={errors.confirmPassword?.message} />
						</div>
					</fieldset>
					<div className="flex flex-wrap items-center justify-between gap-3">
						<AuthAlert tone="blue" icon={<IconInfoCircle />}>
							{t('password-change-notice')}
						</AuthAlert>
						<Button type="submit" disabled={isPending} loading={isPending}>
							{t('change-password')}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	);
};
