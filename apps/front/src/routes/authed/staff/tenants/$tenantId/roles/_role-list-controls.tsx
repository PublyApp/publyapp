import { IconChevronDown, IconFilter } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { SELECTION_LOCKED_TITLE_KEY } from '~/components/table/data-table-chrome';
import { Button } from '~/components/ui/button';
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { Segmented } from '~/components/ui/segmented';

import type {
	StaffTenantRolesViewMode,
	StaffTenantRoleTypeFilter,
} from './_roles-search-params';

const ROLE_VIEWS = ['cards', 'table'] as const;

export const RoleViewToggle = ({
	view,
	onChange,
	testId,
}: {
	view: StaffTenantRolesViewMode;
	onChange: (next: StaffTenantRolesViewMode) => void;
	testId: string;
}) => {
	const { t } = useTranslation('common');

	return (
		<Segmented
			value={view}
			options={ROLE_VIEWS}
			label={(code) => (code === 'cards' ? t('cards-view') : t('table-view'))}
			ariaLabel={t('view-toggle-aria-label')}
			itemTestId={(code) => `${testId}-view-toggle-${code}`}
			onChange={onChange}
		/>
	);
};

const formatRoleTypeFilterLabel = (
	value: StaffTenantRoleTypeFilter | undefined,
	t: (key: string) => string,
): string => {
	if (value === 'true') {
		return t('system');
	}

	if (value === 'false') {
		return t('custom');
	}

	return t('all-types');
};

export const RoleTypeFilter = ({
	value,
	onChange,
	testId,
	disabled,
}: {
	value: StaffTenantRoleTypeFilter | undefined;
	onChange: (next: StaffTenantRoleTypeFilter | undefined) => void;
	testId: string;
	disabled?: boolean;
}) => {
	const { t } = useTranslation('common');
	const label = formatRoleTypeFilterLabel(value, t);

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						type="button"
						variant="outline"
						className="publy-data-table-filter-button max-w-64 text-[13px]"
						data-testid={`${testId}-type-filter-trigger`}
						disabled={disabled}
						title={disabled ? t(SELECTION_LOCKED_TITLE_KEY) : undefined}
					/>
				}
			>
				<IconFilter
					aria-hidden="true"
					className="size-[15px] text-[var(--publy-foreground-secondary)]"
				/>
				<span className="truncate">{label}</span>
				<IconChevronDown aria-hidden="true" className="size-3" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" sideOffset={6}>
				<DropdownMenuCheckboxItem
					checked={value === undefined}
					closeOnClick
					data-testid={`${testId}-type-filter-all`}
					onCheckedChange={() => onChange(undefined)}
				>
					{t('all-types')}
				</DropdownMenuCheckboxItem>
				<DropdownMenuCheckboxItem
					checked={value === 'true'}
					closeOnClick
					data-testid={`${testId}-type-filter-system`}
					onCheckedChange={() => onChange('true')}
				>
					{t('system')}
				</DropdownMenuCheckboxItem>
				<DropdownMenuCheckboxItem
					checked={value === 'false'}
					closeOnClick
					data-testid={`${testId}-type-filter-custom`}
					onCheckedChange={() => onChange('false')}
				>
					{t('custom')}
				</DropdownMenuCheckboxItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={() => onChange(undefined)}>
					{t('clear')}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
};
