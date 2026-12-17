import { Combobox } from '@base-ui/react/combobox';
import { useTranslation } from 'react-i18next';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';

import type { RolePickerOption } from './role-picker-options';

// The highlight every other menu uses (dropdown-menu, select).
const OPTION_CLASS =
	'flex cursor-default flex-col rounded-[var(--publy-radius-menu-item)] px-3 py-1.5 text-sm outline-none data-highlighted:bg-[color-mix(in_oklch,var(--popover-surface),var(--foreground)_5%)] data-disabled:opacity-60';

// Keeps the input focused: the list must stay open.
const keepInputFocus = (event: { preventDefault: () => void }) =>
	event.preventDefault();

type ListStatus = 'pending' | 'ready' | 'error';

const RoleOptionItem = ({ option }: { option: RolePickerOption }) => {
	const { t } = useTranslation('common');

	return (
		<Combobox.Item
			key={option.id}
			value={option}
			disabled={option.disabledReason !== undefined}
			className={OPTION_CLASS}
			data-testid={`role-picker-option-${option.id}`}
		>
			<span className="flex items-center gap-2">
				<span className="truncate font-medium">{option.label}</span>
				{option.isDefault ? (
					<Badge variant="secondary">{t('default')}</Badge>
				) : null}
			</span>
			<span className="truncate text-xs text-muted-foreground">
				{option.disabledReason ?? option.description}
			</span>
		</Combobox.Item>
	);
};

const RoleListEmpty = ({
	status,
	search,
}: {
	status: ListStatus;
	search: string;
}) => {
	const { t } = useTranslation('common');
	if (status !== 'ready') {
		return <Combobox.Empty />;
	}

	return (
		<Combobox.Empty>
			<p className="px-3 py-2 text-[13px] text-muted-foreground">
				{search.trim() === '' ? t('no-roles-available') : t('no-roles-match')}
			</p>
		</Combobox.Empty>
	);
};

const RoleListError = ({
	error,
	onRetry,
}: {
	error: string | undefined;
	onRetry: (() => void) | undefined;
}) => {
	const { t } = useTranslation('common');

	return (
		<div className="space-y-1 border-t px-3 py-2 text-[13px]">
			<p className="text-destructive">{error}</p>
			{onRetry === undefined ? null : (
				<Button
					type="button"
					variant="ghost"
					size="sm"
					onMouseDown={keepInputFocus}
					onClick={onRetry}
				>
					{t('retry')}
				</Button>
			)}
		</div>
	);
};

/** Stays mounted while the next page loads, so keyboard focus is kept. */
const RoleLoadMore = ({
	onLoadMore,
}: {
	onLoadMore: (() => void) | undefined;
}) => {
	const { t } = useTranslation('common');

	return (
		<button
			type="button"
			className="w-full border-t px-3 py-2 text-center text-[13px] text-muted-foreground hover:text-foreground"
			onMouseDown={keepInputFocus}
			aria-disabled={onLoadMore === undefined}
			onClick={onLoadMore}
		>
			{t('role-picker-load-more')}
		</button>
	);
};

export type RoleListProps = {
	options: RolePickerOption[];
	status: ListStatus;
	search: string;
	error: string | undefined;
	onLoadMore: (() => void) | undefined;
	onRetry: (() => void) | undefined;
};

/** The open list: options, then the empty line, a failed-load line with Retry,
 * or « Load more ». */
export const RoleList = ({
	options,
	status,
	search,
	error,
	onLoadMore,
	onRetry,
}: RoleListProps) => {
	const hasOptions = options.length > 0;
	const isLoadingMore = status === 'pending' && hasOptions;

	return (
		<>
			<Combobox.List>
				{(option: RolePickerOption) => (
					<RoleOptionItem key={option.id} option={option} />
				)}
			</Combobox.List>
			<RoleListEmpty status={status} search={search} />
			{status === 'error' && hasOptions ? (
				<RoleListError error={error} onRetry={onRetry} />
			) : null}
			{onLoadMore !== undefined || isLoadingMore ? (
				<RoleLoadMore onLoadMore={onLoadMore} />
			) : null}
		</>
	);
};
