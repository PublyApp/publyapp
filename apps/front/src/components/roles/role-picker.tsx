import { Combobox } from '@base-ui/react/combobox';
import type { BaseUIEvent } from '@base-ui/react/types';
import { IconX } from '@tabler/icons-react';
import { useId, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { renderFieldHelper } from '~/components/field/field-helper-text';
import { Button } from '~/components/ui/button';
import { LoadingSpinner } from '~/components/ui/loading-spinner';

import { RoleList } from './role-picker-list';
import type { RolePickerOption } from './role-picker-options';

export type RolePickerProps = {
	label: string;
	/** The current page(s) of the server search: never the whole catalogue. */
	options: RolePickerOption[];
	selected: RolePickerOption[];
	onSelectedChange: (selected: RolePickerOption[]) => void;
	search: string;
	onSearchChange: (search: string) => void;
	/** `pending`: the typed text is being searched (the rows shown are stale);
	 * `more`: the next page is loading. */
	status: 'pending' | 'more' | 'ready' | 'error';
	/** A form error or the failure of the roles query, under the field. */
	error?: string;
	/** Set when the server has more roles for this search. */
	onLoadMore?: () => void;
	/** Set while the load failed: re-runs it. */
	onRetry?: () => void;
	isDisabled?: boolean;
	/** A neutral line under the field, replaced by `error` when there is one. */
	hint?: string;
};

// Escape on a closed list must keep the roles and reach the host's close rule.
const toValueChangeHandler =
	(onSelectedChange: (selected: RolePickerOption[]) => void) =>
	(
		next: RolePickerOption[],
		details: {
			reason: string;
			cancel: () => void;
			allowPropagation: () => void;
		},
	) => {
		if (details.reason === 'escape-key') {
			details.cancel();
			details.allowPropagation();
			return;
		}
		onSelectedChange(next);
	};

// Enter never submits the form, and never picks from a list that is stale
// while the typed text is still being searched.
const blockEnterSubmit = (event: KeyboardEvent<HTMLElement>) => {
	if (event.key === 'Enter') {
		event.preventDefault();
	}
};
const toInputKeyDown =
	(status: RolePickerProps['status']) =>
	(event: BaseUIEvent<KeyboardEvent<HTMLElement>>) => {
		if (event.key === 'Enter' && status === 'pending') {
			event.preventBaseUIHandler();
		}
	};

const RoleChip = ({ option }: { option: RolePickerOption }) => {
	const { t } = useTranslation('common');

	return (
		<Combobox.Chip className="inline-flex h-[26px] items-center gap-1 rounded-full border border-border bg-card pr-1 pl-2.5 text-xs font-medium whitespace-nowrap">
			{option.label}
			<Combobox.ChipRemove
				aria-label={t('role-picker-remove', { name: option.label })}
				className="inline-flex size-[18px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
			>
				<IconX aria-hidden="true" className="size-3" />
			</Combobox.ChipRemove>
		</Combobox.Chip>
	);
};

/** Under the field: hint or error, and Retry when no list carries it. */
const RolePickerFooter = ({
	error,
	hint,
	helperId,
	onRetry,
}: {
	error: string | undefined;
	hint: string | undefined;
	helperId: string;
	onRetry: (() => void) | undefined;
}) => {
	const { t } = useTranslation('common');

	return (
		<>
			{error === undefined && hint !== undefined ? (
				<p
					id={helperId}
					data-slot="field-helper"
					className="text-xs leading-[18px] text-muted-foreground"
				>
					{hint}
				</p>
			) : null}
			{renderFieldHelper({
				helper: error,
				isInvalid: error !== undefined,
				helperId,
			})}
			{onRetry === undefined ? null : (
				<Button type="button" variant="ghost" size="sm" onClick={onRetry}>
					{t('retry')}
				</Button>
			)}
		</>
	);
};

/** Role autocomplete: the SERVER searches, each pick is a removable chip.
 * Presentational: the host owns the query and the selection. */
export const RolePicker = ({
	label,
	options,
	selected,
	onSelectedChange,
	search,
	onSearchChange,
	status,
	error,
	onLoadMore,
	onRetry,
	isDisabled = false,
	hint,
}: RolePickerProps) => {
	const { t } = useTranslation('common');
	const labelId = useId();
	const helperId = `${labelId}-helper`;
	const anchorRef = useRef<HTMLDivElement | null>(null);
	// The list opens inside the field, so a drawer body scrolls it.
	const listHostRef = useRef<HTMLDivElement | null>(null);

	return (
		<div
			ref={listHostRef}
			className="relative space-y-1.5"
			data-testid="role-picker"
		>
			<p id={labelId} className="text-[13px] font-medium text-foreground">
				{label}
				{selected.length > 0 ? (
					<span className="font-normal text-muted-foreground">
						{' · '}
						{t('roles-selected-count', { count: selected.length })}
					</span>
				) : null}
			</p>
			<Combobox.Root
				multiple
				items={options}
				value={selected}
				autoHighlight
				onValueChange={toValueChangeHandler(onSelectedChange)}
				inputValue={search}
				onInputValueChange={(next) => onSearchChange(next)}
				filter={null}
				itemToStringLabel={(option) => option.label}
				isItemEqualToValue={(option, other) => option.id === other.id}
				disabled={isDisabled}
			>
				<Combobox.Chips
					ref={anchorRef}
					data-invalid={error ? '' : undefined}
					onKeyDown={blockEnterSubmit}
					className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-[12px] bg-background px-2 py-1.5 shadow-[var(--effect-raised-control)] focus-within:ring-3 focus-within:ring-ring/30 data-[invalid]:ring-2 data-[invalid]:ring-destructive/60"
				>
					{selected.map((option) => (
						<RoleChip key={option.id} option={option} />
					))}
					<Combobox.Input
						aria-labelledby={labelId}
						aria-describedby={(error ?? hint) ? helperId : undefined}
						aria-invalid={error ? true : undefined}
						onKeyDown={toInputKeyDown(status)}
						placeholder={t('search-roles')}
						className="h-7 min-w-[140px] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
					/>
					{status === 'pending' || status === 'more' ? (
						<LoadingSpinner />
					) : null}
				</Combobox.Chips>
				{status === 'error' && options.length === 0 ? null : (
					<Combobox.Portal container={listHostRef}>
						<Combobox.Positioner
							anchor={anchorRef}
							sideOffset={6}
							collisionAvoidance={{ side: 'none', align: 'shift' }}
							className="isolate z-(--publy-z-menu) outline-none"
						>
							<Combobox.Popup className="max-h-[25rem] w-(--anchor-width) overflow-y-auto rounded-[12px] bg-popover p-1 text-popover-foreground shadow-[var(--effect-popover)] outline-none">
								<RoleList
									options={options}
									status={status}
									search={search}
									error={error}
									onLoadMore={onLoadMore}
									onRetry={onRetry}
								/>
							</Combobox.Popup>
						</Combobox.Positioner>
					</Combobox.Portal>
				)}
			</Combobox.Root>
			<RolePickerFooter
				error={error}
				hint={hint}
				helperId={helperId}
				onRetry={
					status === 'error' && options.length === 0 ? onRetry : undefined
				}
			/>
		</div>
	);
};
