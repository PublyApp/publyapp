import { Combobox } from '@base-ui/react/combobox';
import { IconX } from '@tabler/icons-react';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { renderFieldHelper } from '~/components/field/field-helper-text';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { LoadingSpinner } from '~/components/ui/loading-spinner';

import type { RolePickerOption } from './role-picker-options';

export type RolePickerProps = {
	label: string;
	/** The current page(s) of the server search: never the whole catalogue. */
	options: RolePickerOption[];
	selected: RolePickerOption[];
	onSelectedChange: (selected: RolePickerOption[]) => void;
	search: string;
	onSearchChange: (search: string) => void;
	status: 'pending' | 'ready' | 'error';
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

// The highlight every other menu uses (dropdown-menu, select).
const OPTION_CLASS =
	'flex cursor-default flex-col rounded-[var(--publy-radius-menu-item)] px-3 py-1.5 text-sm outline-none data-highlighted:bg-[color-mix(in_oklch,var(--popover-surface),var(--foreground)_5%)] data-disabled:opacity-60';

/**
 * Role autocomplete: the user types, the SERVER searches (an organisation can
 * hold any number of roles), each pick becomes a removable chip. Presentational:
 * the host owns the query (`options`, `status`, `onLoadMore`) and the selection,
 * so the staff invite, the tenant invite and a later « change a member's roles »
 * drawer all reuse it by supplying only their own data.
 */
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
	// The list opens inside the field's own container, so a drawer body scrolls
	// it instead of the list covering the drawer header.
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
				onValueChange={(next, details) => {
					// Escape on a closed list would empty the selection: leave the
					// roles alone and let the key reach the host (drawer close rule).
					if (details.reason === 'escape-key') {
						details.cancel();
						details.allowPropagation();
						return;
					}
					onSelectedChange(next);
				}}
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
					onKeyDown={(event) => {
						// An invitation must never leave because Enter was pressed
						// in the search box (the list picks on Enter itself).
						if (event.key === 'Enter') {
							event.preventDefault();
						}
					}}
					className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-[12px] bg-background px-2 py-1.5 shadow-[var(--effect-raised-control)] focus-within:ring-3 focus-within:ring-ring/30 data-[invalid]:ring-2 data-[invalid]:ring-destructive/60"
				>
					{selected.map((option) => (
						<Combobox.Chip
							key={option.id}
							className="inline-flex h-[26px] items-center gap-1 rounded-lg border border-border bg-card pr-1 pl-2.5 text-xs font-medium whitespace-nowrap"
						>
							{option.label}
							<Combobox.ChipRemove
								aria-label={t('role-picker-remove', { name: option.label })}
								className="inline-flex size-[18px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
							>
								<IconX aria-hidden="true" className="size-3" />
							</Combobox.ChipRemove>
						</Combobox.Chip>
					))}
					<Combobox.Input
						aria-labelledby={labelId}
						aria-describedby={(error ?? hint) ? helperId : undefined}
						aria-invalid={error ? true : undefined}
						placeholder={t('search-roles')}
						className="h-7 min-w-[140px] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
					/>
					{status === 'pending' ? <LoadingSpinner /> : null}
				</Combobox.Chips>
				{status === 'error' && options.length === 0 ? null : (
					<Combobox.Portal container={listHostRef}>
						<Combobox.Positioner
							anchor={anchorRef}
							sideOffset={6}
							collisionAvoidance={{ side: 'none', align: 'shift' }}
							className="isolate z-(--publy-z-menu) outline-none"
						>
							<Combobox.Popup className="max-h-64 w-(--anchor-width) overflow-y-auto rounded-[10px] bg-popover-surface p-1 text-popover-foreground shadow-[var(--effect-popover)] outline-none">
								<Combobox.List>
									{(option: RolePickerOption) => (
										<Combobox.Item
											key={option.id}
											value={option}
											disabled={option.disabledReason !== undefined}
											className={OPTION_CLASS}
											data-testid={`role-picker-option-${option.id}`}
										>
											<span className="flex items-center gap-2">
												<span className="truncate font-medium">
													{option.label}
												</span>
												{option.isDefault ? (
													<Badge variant="secondary">{t('default')}</Badge>
												) : null}
											</span>
											<span className="truncate text-xs text-muted-foreground">
												{option.disabledReason ?? option.description}
											</span>
										</Combobox.Item>
									)}
								</Combobox.List>
								<Combobox.Empty>
									{status === 'ready' ? (
										<p className="px-3 py-2 text-[13px] text-muted-foreground">
											{search.trim() === ''
												? t('no-roles-available')
												: t('no-roles-match')}
										</p>
									) : null}
								</Combobox.Empty>
								{status === 'error' && options.length > 0 ? (
									<div className="space-y-1 border-t px-3 py-2 text-[13px]">
										<p className="text-destructive">{error}</p>
										{onRetry === undefined ? null : (
											<Button
												type="button"
												variant="ghost"
												size="sm"
												// Keeps the input focused: the list must stay open.
												onMouseDown={(event) => event.preventDefault()}
												onClick={onRetry}
											>
												{t('retry')}
											</Button>
										)}
									</div>
								) : null}
								{onLoadMore === undefined &&
								!(status === 'pending' && options.length > 0) ? null : (
									<button
										type="button"
										className="w-full border-t px-3 py-2 text-center text-[13px] text-muted-foreground hover:text-foreground"
										// Keeps the input focused: the list must stay open.
										onMouseDown={(event) => event.preventDefault()}
										// Stays mounted while the next page loads, so keyboard focus is kept.
										aria-disabled={onLoadMore === undefined}
										onClick={onLoadMore}
									>
										{t('role-picker-load-more')}
									</button>
								)}
							</Combobox.Popup>
						</Combobox.Positioner>
					</Combobox.Portal>
				)}
			</Combobox.Root>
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
			{status === 'error' && options.length === 0 && onRetry !== undefined ? (
				<Button type="button" variant="ghost" size="sm" onClick={onRetry}>
					{t('retry')}
				</Button>
			) : null}
		</div>
	);
};
