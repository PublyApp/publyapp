import type { ComponentProps } from 'react';
import { Input } from '~/components/ui/input';
import { cn } from '~/lib/utils';

type AuthTextFieldProps = Omit<ComponentProps<typeof Input>, 'id'> & {
	id: string;
	label: string;
	/** The validation message under the field, if any. */
	error?: string;
	/** Layout of the wrapper (e.g. `flex-1`). */
	className?: string;
};

/** A labelled required text field of the auth forms, with its error line. */
export const AuthTextField = ({
	id,
	label,
	error,
	className,
	...inputProps
}: AuthTextFieldProps) => (
	<div className={cn('space-y-1.5', className)}>
		<label htmlFor={id} className="text-[13px] font-medium text-foreground">
			{label}
		</label>
		<Input
			{...inputProps}
			id={id}
			required
			aria-invalid={Boolean(error) || undefined}
		/>
		{error ? <p className="text-xs text-destructive">{error}</p> : null}
	</div>
);
