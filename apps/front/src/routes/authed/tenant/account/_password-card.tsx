import { IconCheck, IconInfoCircle, IconLock } from '@tabler/icons-react';
import type { BaseSyntheticEvent, ReactNode } from 'react';
import {
	useWatch,
	type UseFormRegisterReturn,
	type UseFormReturn,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { AuthAlert } from '~/components/auth/auth-alert';
import { PasswordInput } from '~/components/auth/password-field';
import { FieldRow } from '~/components/field/field-group';
import { Button } from '~/components/ui/button';
import { SectionCard } from '~/components/ui/section-card';
import { toCurrentUser, useCurrentUserQuery } from '~/lib/query/auth';
import { cn } from '~/lib/utils';

import { PASSWORD_MIN_LENGTH } from '@org/shared-ts/lib/auth-password-policy';

import type { ChangePasswordValues } from './_password-form';

const FieldError = ({ id, message }: { id: string; message?: string }) =>
	message ? (
		<p id={id} role="alert" className="text-xs text-destructive">
			{message}
		</p>
	) : null;

/** The live « 12 characters minimum » line: length only, like the API's rule. */
const MinLengthHint = ({ length }: { length: number }) => {
	const { t } = useTranslation('account');
	const isMet = length >= PASSWORD_MIN_LENGTH;

	return (
		<p
			id="account-new-password-hint"
			data-testid="password-min-length-hint"
			data-met={isMet}
			className="mt-0.5 flex items-center gap-2 text-xs leading-normal text-muted-foreground"
		>
			<span
				aria-hidden="true"
				className={cn(
					'grid size-3.5 place-items-center rounded-[var(--publy-radius-chip)]',
					isMet
						? 'bg-(--publy-chip-active-bg) text-(--publy-chip-active-text)'
						: 'bg-muted text-muted-foreground',
				)}
			>
				<IconCheck className="size-2.5" stroke={3} />
			</span>
			{t('password-min-length-hint', { characters: PASSWORD_MIN_LENGTH })}
		</p>
	);
};

// The mock-up's roomier row: 16px padding, a bold foreground label.
const ROW_SPACING = 'gap-x-6 px-4 py-4';
const ROW_LABEL = 'pt-2.5 [&_label]:font-medium [&_label]:text-foreground';
// The mock-up's field: 40px, raised, no border, capped at 360px.
const CONTROL =
	'h-11 rounded-xl border-transparent bg-background pl-3 shadow-[var(--effect-raised-control)] md:h-10 md:text-sm lg:text-sm';

/** One label-left row: the label, the capped field, then its hint and its error. */
const PasswordRow = ({
	id,
	label,
	register,
	error,
	autoComplete,
	hint,
}: {
	id: string;
	label: string;
	register: UseFormRegisterReturn;
	error?: string;
	autoComplete: string;
	hint?: ReactNode;
}) => {
	// Only reference what is rendered: the hint and the error of this row.
	const describedBy =
		[hint ? `${id}-hint` : '', error ? `${id}-error` : '']
			.filter(Boolean)
			.join(' ') || undefined;

	return (
		<FieldRow
			label={label}
			htmlFor={id}
			className={ROW_SPACING}
			labelClassName={ROW_LABEL}
		>
			<div className="max-w-[360px]">
				<PasswordInput
					id={id}
					register={register}
					invalid={Boolean(error)}
					describedBy={describedBy}
					autoComplete={autoComplete}
					className={CONTROL}
				/>
			</div>
			{hint}
			<FieldError id={`${id}-error`} message={error} />
		</FieldRow>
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
	const { register, control, formState } = methods;
	const email = toCurrentUser(useCurrentUserQuery().data)?.email ?? '';
	// useWatch, not watch(): the compiler-memoised card would not re-render on typing.
	const newPassword = useWatch({ control, name: 'newPassword' });
	const { errors } = formState;

	return (
		<SectionCard
			label={t('change-password')}
			icon={<IconLock aria-hidden="true" />}
			contentClassName="@container [--field-row-label:280px]"
		>
			<form
				onSubmit={onSubmit}
				noValidate
				data-testid="tenant-account-password-form"
			>
				{/* Tells a password manager which saved account this change is for. */}
				<input
					type="text"
					name="username"
					autoComplete="username"
					value={email}
					readOnly
					tabIndex={-1}
					aria-hidden="true"
					className="sr-only"
				/>
				<fieldset disabled={isPending} className="m-0 min-w-0 border-0 p-0">
					<PasswordRow
						id="account-current-password"
						label={t('current-password')}
						register={register('currentPassword')}
						error={errors.currentPassword?.message}
						autoComplete="current-password"
					/>
					<PasswordRow
						id="account-new-password"
						label={t('new-password')}
						register={register('newPassword')}
						error={errors.newPassword?.message}
						autoComplete="new-password"
						hint={<MinLengthHint length={newPassword.length} />}
					/>
					<PasswordRow
						id="account-confirm-password"
						label={t('confirm-new-password')}
						register={register('confirmPassword')}
						error={errors.confirmPassword?.message}
						autoComplete="new-password"
					/>
				</fieldset>
				<div className="flex flex-wrap items-center justify-between gap-3 border-t p-4">
					<AuthAlert
						tone="blue"
						role="status"
						icon={<IconInfoCircle />}
						className="max-w-[560px] flex-1 border-0"
					>
						{t('password-change-notice')}
					</AuthAlert>
					<Button type="submit" disabled={isPending} loading={isPending}>
						{t('change-password')}
					</Button>
				</div>
			</form>
		</SectionCard>
	);
};
