import { Combobox } from '@base-ui/react/combobox';
import type { BaseUIEvent } from '@base-ui/react/types';
import { IconX } from '@tabler/icons-react';
import { useId, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { renderFieldHelper } from '~/components/field/field-helper-text';
import { Button } from '~/components/ui/button';
import { FIELD_SURFACE } from '~/components/ui/field-surface';
import { Label } from '~/components/ui/label';
import { LoadingSpinner } from '~/components/ui/loading-spinner';
import { ScrollArea } from '~/components/ui/scroll-area';
import { SEARCH_MAX_LENGTH } from '~/lib/url-state/table-search-params';

import { RoleList } from './role-picker-list';
import type { RolePickerOption } from './role-picker-options';
import type { RolePickerStatus } from './use-role-picker-source';

export type RolePickerProps = {
	label: string;
	options: RolePickerOption[];
	selected: RolePickerOption[];
	onSelectedChange: (selected: RolePickerOption[]) => void;
	search: string;
	onSearchChange: (search: string) => void;
	status: RolePickerStatus;
	error?: string;
	onLoadMore?: () => void;
	onRetry?: () => void;
	isDisabled?: boolean;
	hint?: string;
};

// Escape on a closed list keeps the roles and reaches the host's close rule.
const toValueChangeHandler =
	(onSelectedChange: (selected: RolePickerOption[]) => void) =>
	(next: RolePickerOption[], details: Combobox.Root.ChangeEventDetails) => {
		if (details.reason === 'escape-key') {
			details.cancel();
			details.allowPropagation();
			return;
		}
		onSelectedChange(next);
	};

// Enter never submits, nor picks from a list stale while the text is searched.
const toInputKeyDown =
	(status: RolePickerProps['status']) =>
	(event: BaseUIEvent<KeyboardEvent<HTMLElement>>) => {
		if (event.key !== 'Enter') {
			return;
		}
		event.preventDefault();
		if (status === 'pending') {
			event.preventBaseUIHandler();
		}
	};

const RoleChip = ({ option }: { option: RolePickerOption }) => {
	const { t } = useTranslation('common');

	return (
		<Combobox.Chip className="inline-flex h-[26px] items-center gap-1 rounded-lg border border-border bg-card pr-1 pl-2.5 text-xs font-medium whitespace-nowrap max-w-full">
			<span className="truncate" title={option.label}>
				{option.label}
			</span>
			<Combobox.ChipRemove
				aria-label={t('role-picker-remove', { name: option.label })}
				className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
			>
				<IconX aria-hidden="true" className="size-3" />
			</Combobox.ChipRemove>
		</Combobox.Chip>
	);
};

/** Under the field: hint or error, and Retry when no list shows it. */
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
			{renderFieldHelper({
				helper: error ?? hint,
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

/** Role autocomplete: the server searches, each pick is a chip (host-owned data). */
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
	const inputId = useId();
	const helperId = `${inputId}-helper`;
	const anchorRef = useRef<HTMLDivElement | null>(null);
	// The list opens inside the field, so a drawer body scrolls it.
	const listHostRef = useRef<HTMLDivElement | null>(null);

	return (
		<div
			ref={listHostRef}
			className="relative space-y-1.5"
			data-testid="role-picker"
		>
			<Label htmlFor={inputId}>
				{label}
				{selected.length > 0 ? (
					<span className="font-normal text-muted-foreground">
						{' · '}
						{t('roles-selected-count', { count: selected.length })}
					</span>
				) : null}
			</Label>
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
					className={`${FIELD_SURFACE} flex min-h-11 flex-wrap items-center gap-1.5 px-2 py-1.5 md:min-h-10 has-focus-visible:border-ring has-focus-visible:bg-background has-focus-visible:ring-3 has-focus-visible:ring-ring/30 data-invalid:border-field-invalid data-invalid:ring-3 data-invalid:ring-field-invalid-ring`}
				>
					{selected.map((option) => (
						<RoleChip key={option.id} option={option} />
					))}
					<Combobox.Input
						id={inputId}
						aria-describedby={(error ?? hint) ? helperId : undefined}
						aria-invalid={error ? true : undefined}
						onKeyDown={toInputKeyDown(status)}
						placeholder={t('search-roles')}
						maxLength={SEARCH_MAX_LENGTH}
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
							<Combobox.Popup className="w-(--anchor-width) rounded-[10px] bg-popover-surface p-1 text-popover-foreground shadow-[var(--effect-popover)] outline-none">
								<ScrollArea
									scrollAreaLabel={t('scroll-area-label')}
									className="max-h-[25rem]"
								>
									<RoleList
										options={options}
										status={status}
										search={search}
										error={error}
										onLoadMore={onLoadMore}
										onRetry={onRetry}
									/>
								</ScrollArea>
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
