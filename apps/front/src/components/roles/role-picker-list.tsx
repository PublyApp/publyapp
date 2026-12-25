import { Combobox } from '@base-ui/react/combobox';
import { useTranslation } from 'react-i18next';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';

import type { RolePickerProps } from './role-picker';
import type { RolePickerOption } from './role-picker-options';

const OPTION_CLASS =
	'group flex cursor-default flex-col rounded-[var(--publy-radius-menu-item)] px-3 py-1.5 text-sm outline-none data-highlighted:bg-[color-mix(in_oklch,var(--popover-surface),var(--foreground)_5%)]';

const keepInputFocus = (event: { preventDefault: () => void }) =>
	event.preventDefault();

type ListStatus = RolePickerProps['status'];
// Module level, so its identity is stable: an inline ref re-runs at every render and would scroll again.
const scrollErrorIntoView = (row: HTMLElement | null) =>
	row?.scrollIntoView?.({ block: 'nearest' });
const RoleListError = ({
	error,
	onRetry,
}: {
	error: string | undefined;
	onRetry: (() => void) | undefined;
}) => {
	const { t } = useTranslation('common');

	return (
		<div
			ref={scrollErrorIntoView}
			className="space-y-1 border-t px-3 py-2 text-[13px]"
		>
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

export type RoleListProps = {
	options: RolePickerOption[];
	status: ListStatus;
	search: string;
	error: string | undefined;
	onLoadMore: (() => void) | undefined;
	onRetry: (() => void) | undefined;
};

/** The open list: options, empty line, load error with Retry, « Load more ». */
export const RoleList = ({
	options,
	status,
	search,
	error,
	onLoadMore,
	onRetry,
}: RoleListProps) => {
	const { t } = useTranslation('common');
	const hasOptions = options.length > 0;

	return (
		<>
			<Combobox.List>
				{(option: RolePickerOption) => (
					<Combobox.Item
						key={option.id}
						value={option}
						disabled={option.disabledReason !== undefined}
						className={OPTION_CLASS}
						data-testid={`role-picker-option-${option.id}`}
					>
						<span className="flex items-center gap-2 group-data-disabled:opacity-60">
							<span className="truncate font-medium">{option.label}</span>
							{option.isDefault ? (
								<Badge variant="secondary">{t('default')}</Badge>
							) : null}
						</span>
						<span className="line-clamp-2 text-xs text-muted-foreground">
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
			{status === 'error' && hasOptions ? (
				<RoleListError error={error} onRetry={onRetry} />
			) : null}
			{onLoadMore !== undefined || status === 'more' ? (
				<button
					type="button"
					className="w-full border-t px-3 py-2 text-center text-[13px] text-muted-foreground hover:text-foreground"
					onMouseDown={keepInputFocus}
					aria-disabled={onLoadMore === undefined}
					onClick={onLoadMore}
				>
					{t('role-picker-load-more')}
				</button>
			) : null}
		</>
	);
};
