import { IconCircle, IconCircleCheckFilled } from '@tabler/icons-react';
import { useId, useRef, type ReactNode } from 'react';
import {
	Controller,
	useFormContext,
	useWatch,
	type Control,
	type ControllerRenderProps,
} from 'react-hook-form';
import { FieldRow } from '~/components/field/field-group';
import { CodeSelect } from '~/components/ui/code-select';
import { Input } from '~/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
} from '~/components/ui/select';
import { Textarea } from '~/components/ui/textarea';
import { cn } from '~/lib/utils';

import { getUserRole } from './_tenants-new-schema';
import {
	USER_ROLE_OPTIONS,
	type NewTenantRole,
	type TenantCreateFormValues,
} from './_tenants-new-types';
import { trimTrailingHyphens, typedTenantCode } from './tenants-new-helpers';

const FieldNote = ({ error, help }: { error?: string; help?: ReactNode }) => {
	if (error) {
		return <p className="text-xs text-destructive">{error}</p>;
	}
	return help ? <p className="text-xs text-muted-foreground">{help}</p> : null;
};

type StringField =
	| 'name'
	| 'code'
	| 'customSeats'
	| 'legalName'
	| 'description'
	| 'websiteUrl'
	| 'billingEmail'
	| 'supportEmail'
	| 'notes';

/** A `FieldRow` around one RHF text input. */
export const TextRow = ({
	name,
	label,
	placeholder,
	help,
	badge,
	type = 'text',
	inputMode,
	mono = false,
	isDisabled,
}: {
	name: StringField;
	label: string;
	placeholder?: string;
	help?: ReactNode;
	badge?: ReactNode;
	type?: 'text' | 'email';
	inputMode?: 'numeric';
	mono?: boolean;
	isDisabled?: boolean;
}) => {
	const id = useId();
	const { control } = useFormContext<TenantCreateFormValues>();

	return (
		<FieldRow label={label} badge={badge} htmlFor={id}>
			<Controller
				name={name}
				control={control}
				render={({ field, fieldState: { error } }) => (
					<>
						<Input
							id={id}
							type={type}
							inputMode={inputMode}
							value={typeof field.value === 'string' ? field.value : ''}
							placeholder={placeholder}
							disabled={isDisabled}
							onBlur={field.onBlur}
							onChange={(event) => {
								field.onChange(event.target.value);
							}}
							aria-invalid={Boolean(error) || undefined}
							className={mono ? 'font-mono' : undefined}
						/>
						<FieldNote error={error?.message} help={help} />
					</>
				)}
			/>
		</FieldRow>
	);
};

/** A `FieldRow` around one RHF textarea (the prototype's two-row textareas). */
export const TextareaRow = ({
	name,
	label,
	placeholder,
	help,
	badge,
	isDisabled,
}: {
	name: StringField;
	label: string;
	placeholder?: string;
	help?: ReactNode;
	badge?: ReactNode;
	isDisabled?: boolean;
}) => {
	const id = useId();
	const { control } = useFormContext<TenantCreateFormValues>();

	return (
		<FieldRow label={label} badge={badge} htmlFor={id}>
			<Controller
				name={name}
				control={control}
				render={({ field, fieldState: { error } }) => (
					<>
						<Textarea
							id={id}
							rows={2}
							value={typeof field.value === 'string' ? field.value : ''}
							placeholder={placeholder}
							disabled={isDisabled}
							onBlur={field.onBlur}
							onChange={(event) => {
								field.onChange(event.target.value);
							}}
							aria-invalid={Boolean(error) || undefined}
							className="min-h-16 resize-none"
						/>
						<FieldNote error={error?.message} help={help} />
					</>
				)}
			/>
		</FieldRow>
	);
};

/** A `FieldRow` around the prototype's `CodeSelect` (the timezone). */
export const CodeSelectRow = ({
	name,
	label,
	options,
	isDisabled,
}: {
	name: 'timezone';
	label: string;
	options: readonly { value: string; label: string }[];
	isDisabled?: boolean;
}) => {
	const id = useId();
	const { control } = useFormContext<TenantCreateFormValues>();
	const values = options.map((option) => option.value);
	const labelOf = (code: string) =>
		options.find((option) => option.value === code)?.label ?? code;

	return (
		<FieldRow label={label} htmlFor={id}>
			<Controller
				name={name}
				control={control}
				render={({ field, fieldState: { error } }) => (
					<>
						<CodeSelect
							id={id}
							ariaLabel={label}
							value={typeof field.value === 'string' ? field.value : ''}
							options={values}
							label={labelOf}
							onChange={(next) => {
								field.onChange(next);
							}}
							disabled={isDisabled}
							className="w-full"
						/>
						<FieldNote error={error?.message} />
					</>
				)}
			/>
		</FieldRow>
	);
};

/** The code input: the text is folded as it is typed (the caret stays in place),
 * left alone while a dead key or an IME composes, and a final hyphen goes when
 * the field is left. */
const CodeInput = ({
	id,
	field,
	placeholder,
	isDisabled,
	isInvalid,
}: {
	id: string;
	field: ControllerRenderProps<TenantCreateFormValues, 'code'>;
	placeholder: string;
	isDisabled?: boolean;
	isInvalid: boolean;
}) => {
	const { getValues, setValue } = useFormContext<TenantCreateFormValues>();
	const isComposing = useRef(false);

	return (
		<Input
			id={id}
			value={field.value}
			placeholder={placeholder}
			disabled={isDisabled}
			onBlur={() => {
				const cleaned = trimTrailingHyphens(field.value);
				if (cleaned !== field.value) {
					field.onChange(cleaned);
				}
				field.onBlur();
			}}
			onCompositionStart={() => {
				isComposing.current = true;
			}}
			onCompositionEnd={(event) => {
				isComposing.current = false;
				field.onChange(typedTenantCode(event.currentTarget.value));
			}}
			onChange={(event) => {
				const input = event.target;
				const typed = input.value;
				const next = isComposing.current ? typed : typedTenantCode(typed);
				field.onChange(next);
				if (!getValues('codeEdited')) {
					setValue('codeEdited', true);
				}
				if (next !== typed) {
					const caret = typedTenantCode(
						typed.slice(0, input.selectionStart ?? typed.length),
					).length;
					queueMicrotask(() => {
						input.setSelectionRange(caret, caret);
					});
				}
			}}
			aria-invalid={isInvalid || undefined}
			className="font-mono"
		/>
	);
};

/**
 * The `Identifiant` row: a mono slug input whose help line previews the
 * address (`publyapp.com/<code>`, else a note that a random one is created). Typing
 * slugifies the value and marks `codeEdited`, so a later name edit no longer
 * overwrites it.
 */
export const SlugRow = ({
	label,
	placeholder,
	generatedLabel,
	randomLabel,
	isDisabled,
}: {
	label: string;
	placeholder: string;
	/** Shown while the name and the code are both empty. */
	generatedLabel: string;
	/** Shown when a name is typed and the code is empty: the API picks one. */
	randomLabel: string;
	isDisabled?: boolean;
}) => {
	const id = useId();
	const { control } = useFormContext<TenantCreateFormValues>();
	const code = useWatch({ control, name: 'code' }) ?? '';
	const name = useWatch({ control, name: 'name' }) ?? '';
	const codeEdited = useWatch({ control, name: 'codeEdited' });
	// Once a name is typed or the code was edited, an empty code is not filled
	// from the name any more: the API picks one.
	const emptyCodeLabel =
		name.trim().length > 0 || codeEdited ? randomLabel : generatedLabel;

	return (
		<FieldRow label={label} htmlFor={id}>
			<Controller
				name="code"
				control={control}
				render={({ field, fieldState: { error } }) => (
					<>
						<CodeInput
							id={id}
							field={field}
							placeholder={placeholder}
							isDisabled={isDisabled}
							isInvalid={Boolean(error)}
						/>
						{error ? (
							<p className="text-xs text-destructive">{error.message}</p>
						) : (
							<p className="text-xs text-muted-foreground">
								publyapp.com/
								<span className="font-medium text-foreground">
									{code.length > 0 ? code : emptyCodeLabel}
								</span>
							</p>
						)}
					</>
				)}
			/>
		</FieldRow>
	);
};

/** Compact select styled as the honesty-override "Owner → amber, Member →
 * neutral" chip (reuses the same tone classes as the Users-tab role chip). */
export const MemberLevelSelect = ({
	name,
	value,
	onChange,
	onBlur,
	disabled,
	ariaLabel,
	t,
}: {
	name: string;
	value: NewTenantRole;
	onChange: (value: NewTenantRole) => void;
	onBlur: () => void;
	disabled?: boolean;
	ariaLabel: string;
	t: (key: string) => string;
}) => (
	<Select
		id={name}
		aria-label={ariaLabel}
		value={value}
		onValueChange={(nextValue) => {
			if (typeof nextValue === 'string') {
				onChange(getUserRole(nextValue));
			}
		}}
		disabled={disabled}
	>
		<SelectTrigger
			onBlur={onBlur}
			size="sm"
			className={cn(
				'w-[104px] shrink-0 justify-center gap-1 rounded-[var(--publy-radius-small-control)] border px-2 text-[11px] font-medium shadow-none',
				value === 'owner'
					? 'border-(--publy-chip-pending-border) bg-(--publy-chip-pending-bg) text-(--publy-chip-pending-text)'
					: 'border-border bg-background text-foreground',
			)}
		>
			<span data-slot="select-value">
				{value === 'owner' ? t('owner-chip-label') : t('list-column-member')}
			</span>
		</SelectTrigger>
		<SelectContent>
			{USER_ROLE_OPTIONS.map((option) => (
				<SelectItem key={option} value={option}>
					{option === 'owner' ? t('owner-chip-label') : t('list-column-member')}
				</SelectItem>
			))}
		</SelectContent>
	</Select>
);

export const ChecklistRow = ({
	checked,
	children,
	testId,
}: {
	checked: boolean;
	children: ReactNode;
	testId: string;
}) => (
	<li
		className={cn(
			'flex items-center gap-2',
			checked ? 'text-foreground' : 'text-muted-foreground',
		)}
		data-testid={testId}
		data-checked={checked}
	>
		{checked ? (
			<IconCircleCheckFilled
				aria-hidden="true"
				className="size-4 shrink-0 text-(--publy-success)"
			/>
		) : (
			<IconCircle aria-hidden="true" className="size-4 shrink-0" />
		)}
		<span>{children}</span>
	</li>
);

/** One email input of the people group, its siblings (badge, role, remove)
 * beside it, and the reason it is wrong under the row, tied to the input. */
export const EmailRow = ({
	control,
	name,
	placeholder,
	label,
	isDisabled,
	children,
}: {
	control: Control<TenantCreateFormValues>;
	name: `owners.${number}.email` | `manualMembers.${number}.email`;
	placeholder: string;
	label: string;
	isDisabled: boolean;
	children: ReactNode;
}) => {
	const errorId = `${name}-error`;
	const { trigger } = useFormContext<TenantCreateFormValues>();

	return (
		<Controller
			name={name}
			control={control}
			render={({ field, fieldState: { error }, formState }) => (
				<div className="flex flex-col gap-1">
					<div className="flex items-center gap-2">
						<Input
							ref={field.ref}
							type="email"
							name={name}
							value={field.value}
							placeholder={placeholder}
							disabled={isDisabled}
							onBlur={field.onBlur}
							onChange={(event) => {
								field.onChange(event.target.value);
								// A duplicate is said on the other row: re-check them all once the
								// first submit has shown the errors.
								if (formState.isSubmitted) {
									void trigger(['owners', 'manualMembers']);
								}
							}}
							aria-label={label}
							aria-invalid={Boolean(error) || undefined}
							aria-describedby={error?.message ? errorId : undefined}
						/>
						{children}
					</div>
					{error?.message ? (
						<p id={errorId} className="text-xs text-destructive">
							{error.message}
						</p>
					) : null}
				</div>
			)}
		/>
	);
};
