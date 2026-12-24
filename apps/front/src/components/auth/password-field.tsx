import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Input } from '~/components/ui/input';
import { cn } from '~/lib/utils';

type PasswordFieldProps = {
	id: string;
	label: string;
	register: UseFormRegisterReturn;
	placeholder?: string;
	invalid?: boolean;
	required?: boolean;
	labelAdornment?: ReactNode;
	autoComplete?: string;
};

type PasswordInputProps = Omit<
	PasswordFieldProps,
	'label' | 'labelAdornment'
> & {
	className?: string;
	describedBy?: string;
};

/** The bare input + show/hide toggle: for rows that lay their own label out. */
export const PasswordInput = ({
	id,
	register,
	placeholder,
	invalid,
	required,
	autoComplete,
	className,
	describedBy,
}: PasswordInputProps) => {
	const { t } = useTranslation('common');
	const [isVisible, setIsVisible] = useState(false);

	return (
		<div className="relative">
			<Input
				{...register}
				id={id}
				type={isVisible ? 'text' : 'password'}
				required={required}
				placeholder={placeholder}
				aria-invalid={invalid || undefined}
				aria-describedby={describedBy}
				autoComplete={autoComplete}
				className={cn('h-11 pr-10 text-sm lg:h-10 lg:text-[13px]', className)}
			/>
			<button
				type="button"
				onClick={() => setIsVisible((previous) => !previous)}
				aria-label={isVisible ? t('hide-password') : t('show-password')}
				className="absolute inset-y-0 right-0 my-auto flex size-[30px] items-center justify-center rounded-[var(--publy-radius-chip)] text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
			>
				{isVisible ? (
					<IconEyeOff aria-hidden="true" className="size-[17px]" />
				) : (
					<IconEye aria-hidden="true" className="size-[17px]" />
				)}
			</button>
		</div>
	);
};

/** Label + password input, shared by every password field across A1–A5. */
export const PasswordField = ({
	label,
	labelAdornment,
	...input
}: PasswordFieldProps) => (
	<div className="space-y-1.5">
		<div className="flex items-center justify-between gap-2">
			<label
				htmlFor={input.id}
				className="text-[13px] font-medium text-foreground"
			>
				{label}
			</label>
			{labelAdornment}
		</div>
		<PasswordInput {...input} />
	</div>
);
