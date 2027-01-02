import { Checkbox } from '@radandevist/radan-ui/checkbox';
import { IconChevronDown } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import { SearchInput } from '~/components/ui/search-input';
import { toggleInSet } from '~/lib/forms/toggle-in-set';
import {
	buildPermissionGroupColumns,
	type PermissionGroup,
} from '~/lib/permissions/permission-group-columns';
import { translatePermissionModuleLabel } from '~/lib/permissions/permission-module-label';
import { cn } from '~/lib/utils';

import { PermissionMatrix as Matrix } from './permission-matrix';

type EditablePermissionMatrixProps = {
	groups: PermissionGroup[];
	value: string[];
	onChange: (value: string[]) => void;
	baselineValue?: string[];
	/** The person may not edit: the boxes are pale and locked. */
	disabled?: boolean;
	/** A save is in flight: the boxes keep their colour and ignore presses. */
	isSaving?: boolean;
};

const matchesFilter = (
	option: { key: string; label: string },
	needle: string,
): boolean => {
	if (needle.length === 0) {
		return true;
	}

	return (
		option.label.toLowerCase().includes(needle) ||
		option.key.toLowerCase().includes(needle)
	);
};

type PermissionModuleGroupProps = {
	group: PermissionGroup;
	selectedKeys: Set<string>;
	baselineKeys: Set<string>;
	filterNeedle: string;
	isCollapsed: boolean;
	disabled: boolean;
	isSaving: boolean;
	onToggleKey: (key: string, checked: boolean) => void;
	onToggleModule: (keys: string[], checked: boolean) => void;
	onToggleCollapsed: (moduleKey: string) => void;
};

const PermissionOptionRow = ({
	option,
	checked,
	isChanged,
	disabled,
	isSaving,
	lockedReason,
	onToggleKey,
}: {
	option: PermissionGroup['options'][number];
	checked: boolean;
	isChanged: boolean;
	disabled: boolean;
	isSaving: boolean;
	/** The viewer may not give it: muted, with this reason in words. */
	lockedReason?: string;
	onToggleKey: (key: string, checked: boolean) => void;
}) => {
	const { t } = useTranslation('staff-tenant-roles');
	const isLocked = lockedReason !== undefined;
	const changedDescriptionId = `permission-changed-${option.key}`;
	const lockedDescriptionId = `permission-locked-${option.key}`;

	return (
		<Matrix.Row
			data-testid={`permission-row-${option.key}`}
			data-changed={isChanged ? 'true' : undefined}
			className={cn(
				'@container py-0 md:py-1.5',
				isChanged && 'bg-[color:var(--publy-primary-soft)]',
			)}
		>
			<Matrix.EditableLine className="min-h-11 py-1 md:min-h-0 md:py-0">
				<Checkbox
					checked={checked}
					disabled={disabled || isLocked}
					readOnly={isSaving}
					aria-label={option.label}
					aria-describedby={
						[
							isChanged ? changedDescriptionId : null,
							isLocked ? lockedDescriptionId : null,
						]
							.filter(Boolean)
							.join(' ') || undefined
					}
					onCheckedChange={(next) => onToggleKey(option.key, Boolean(next))}
				/>
				{/* A narrow column puts the key under the name instead of squeezing it. */}
				<span className="flex min-w-0 flex-1 flex-col @lg:flex-row @lg:items-center @lg:gap-2.5">
					<span
						className={isLocked ? 'text-muted-foreground' : 'text-foreground'}
					>
						{option.label}
						{isLocked ? (
							<span
								id={lockedDescriptionId}
								className="ml-2 text-xs text-muted-foreground"
							>
								{lockedReason}
							</span>
						) : null}
						{isChanged ? (
							<>
								<span aria-hidden="true" className="ml-2.5 text-primary">
									•
								</span>
								<span id={changedDescriptionId} className="sr-only">
									{t('permission-changed-indicator')}
								</span>
							</>
						) : null}
					</span>
					<Matrix.Key className="ml-0 break-all @lg:ml-auto">
						{option.key}
					</Matrix.Key>
				</span>
			</Matrix.EditableLine>
		</Matrix.Row>
	);
};

const PermissionModuleGroup = ({
	group,
	selectedKeys,
	baselineKeys,
	filterNeedle,
	isCollapsed,
	disabled,
	isSaving,
	onToggleKey,
	onToggleModule,
	onToggleCollapsed,
}: PermissionModuleGroupProps) => {
	const { t } = useTranslation('staff-tenant-roles');
	const { t: tCommon } = useTranslation('common');
	const moduleLabel = translatePermissionModuleLabel(group.moduleKey, tCommon);
	const totalCount = group.options.length;
	const selectedCount = group.options.filter((option) =>
		selectedKeys.has(option.key),
	).length;
	const visibleOptions = group.options.filter((option) =>
		matchesFilter(option, filterNeedle),
	);
	// During a search the group box acts on the shown rows only.
	const searching = filterNeedle.length > 0;
	// What the viewer may not give is neither toggled by the module box nor by its row.
	const isChoosable = (option: PermissionGroup['options'][number]) =>
		!option.isUnavailable ||
		selectedKeys.has(option.key) ||
		baselineKeys.has(option.key);
	const scopeKeys = (searching ? visibleOptions : group.options).flatMap(
		(option) => (isChoosable(option) ? [option.key] : []),
	);
	const scopeSelected = scopeKeys.filter((key) => selectedKeys.has(key)).length;
	const allChecked = scopeSelected === scopeKeys.length && scopeKeys.length > 0;
	const someChecked = scopeSelected > 0 && !allChecked;
	const expanded = !isCollapsed && visibleOptions.length > 0;

	return (
		<Matrix.Group data-testid={`permission-module-${group.moduleKey}`}>
			<Matrix.GroupHeader className="py-0 md:py-2">
				<div className="flex min-w-0 items-center gap-3.5 md:gap-2.5">
					<Checkbox
						checked={allChecked}
						indeterminate={someChecked}
						disabled={disabled || scopeKeys.length === 0}
						readOnly={isSaving}
						aria-label={
							searching
								? t('toggle-shown-module-permissions', {
										module: moduleLabel,
										count: scopeKeys.length,
									})
								: t('toggle-all-module-permissions', { module: moduleLabel })
						}
						onCheckedChange={(checked) =>
							onToggleModule(scopeKeys, Boolean(checked))
						}
					/>
					<Matrix.GroupTitle className="flex min-w-0">
						<button
							type="button"
							className="flex min-h-11 min-w-0 items-center gap-1.5 md:min-h-0"
							aria-expanded={expanded}
							onClick={() => onToggleCollapsed(group.moduleKey)}
						>
							<IconChevronDown
								aria-hidden="true"
								className={cn(
									'size-3.5 shrink-0 text-muted-foreground transition-transform',
									expanded ? undefined : '-rotate-90',
								)}
							/>
							<span className="truncate">{moduleLabel}</span>
						</button>
					</Matrix.GroupTitle>
				</div>
				<Matrix.GroupCount>
					{selectedCount} / {totalCount}
					{searching
						? ` · ${t('permissions-group-found', { count: visibleOptions.length })}`
						: null}
				</Matrix.GroupCount>
			</Matrix.GroupHeader>

			{expanded ? (
				<Matrix.List>
					{visibleOptions.map((option) => (
						<PermissionOptionRow
							key={option.key}
							option={option}
							checked={selectedKeys.has(option.key)}
							isChanged={
								selectedKeys.has(option.key) !== baselineKeys.has(option.key)
							}
							disabled={disabled}
							isSaving={isSaving}
							lockedReason={
								isChoosable(option)
									? undefined
									: tCommon('role-unavailable-for-you')
							}
							onToggleKey={onToggleKey}
						/>
					))}
				</Matrix.List>
			) : null}
		</Matrix.Group>
	);
};

/** `value` with every key of `keys` added (checked) or removed (unchecked). */
const withModuleKeys = (
	value: string[],
	keys: string[],
	checked: boolean,
): string[] => {
	const next = new Set(value);
	for (const key of keys) {
		if (checked) {
			next.add(key);
		} else {
			next.delete(key);
		}
	}
	return [...next];
};

const useCollapsedModules = (groups: PermissionGroup[]) => {
	const [collapsedModules, setCollapsedModules] = useState<Set<string>>(
		() => new Set(),
	);
	const anyCollapsed = groups.some((group) =>
		collapsedModules.has(group.moduleKey),
	);

	const toggleCollapsed = (moduleKey: string): void => {
		setCollapsedModules((current) => {
			const next = new Set(current);
			if (next.has(moduleKey)) {
				next.delete(moduleKey);
			} else {
				next.add(moduleKey);
			}
			return next;
		});
	};

	const toggleAllCollapsed = (): void => {
		setCollapsedModules(
			anyCollapsed
				? new Set()
				: new Set(groups.map((group) => group.moduleKey)),
		);
	};

	return {
		collapsedModules,
		anyCollapsed,
		toggleCollapsed,
		toggleAllCollapsed,
	};
};

/** The permission matrix of a role form: filter, counter, one « select all »
 * box per module. The caller owns the selected keys. */
export const EditablePermissionMatrix = ({
	groups,
	value,
	onChange,
	baselineValue,
	disabled = false,
	isSaving = false,
}: EditablePermissionMatrixProps) => {
	const { t } = useTranslation('staff-tenant-roles');
	const [filterDraft, setFilterDraft] = useState('');
	const {
		collapsedModules,
		anyCollapsed,
		toggleCollapsed,
		toggleAllCollapsed,
	} = useCollapsedModules(groups);
	const selectedKeys = useMemo(() => new Set(value), [value]);
	const baselineKeys = useMemo(
		() => new Set(baselineValue ?? value),
		[baselineValue, value],
	);
	const catalogKeys = groups.flatMap((group) =>
		group.options.map((option) => option.key),
	);
	const selectedCount = catalogKeys.filter((key) =>
		selectedKeys.has(key),
	).length;
	const filterNeedle = filterDraft.trim().toLowerCase();
	const visibleGroups = groups.filter((group) =>
		group.options.some((option) => matchesFilter(option, filterNeedle)),
	);
	const [leftGroups, rightGroups] = buildPermissionGroupColumns(visibleGroups);

	const toggleKey = (key: string, checked: boolean): void => {
		onChange([...toggleInSet(value, key, checked)]);
	};

	const toggleModule = (keys: string[], checked: boolean): void => {
		onChange(withModuleKeys(value, keys, checked));
	};

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<SearchInput
					aria-label={t('filter-permissions')}
					value={filterDraft}
					onValueChange={setFilterDraft}
					placeholder={t('filter-permissions')}
					clearLabel={t('clear-permissions-filter')}
					data-testid="permissions-filter"
					onKeyDown={(event) => {
						// The filter sits inside a form: Enter must not submit it.
						if (event.key === 'Enter') {
							event.preventDefault();
						}
					}}
				/>
				<div className="flex flex-wrap items-center gap-2">
					<strong
						className="text-sm font-semibold text-foreground"
						data-testid="permissions-selected-total"
						aria-live="polite"
					>
						{t('permissions-selected-total', {
							selected: selectedCount,
							total: catalogKeys.length,
						})}
					</strong>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-11 md:h-8"
						onClick={toggleAllCollapsed}
						disabled={groups.length === 0}
					>
						{anyCollapsed ? t('expand-all') : t('collapse-all')}
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-11 md:h-8"
						onClick={() => onChange([])}
						disabled={disabled || isSaving || selectedCount === 0}
					>
						{t('common:clear-all')}
					</Button>
				</div>
			</div>

			{visibleGroups.length > 0 ? (
				<Matrix.Root>
					{[leftGroups, rightGroups].map((columnGroups, columnIndex) => (
						<Matrix.Column key={columnIndex}>
							{columnGroups.map((group) => (
								<PermissionModuleGroup
									key={group.moduleKey}
									group={group}
									selectedKeys={selectedKeys}
									baselineKeys={baselineKeys}
									filterNeedle={filterNeedle}
									isCollapsed={collapsedModules.has(group.moduleKey)}
									disabled={disabled}
									isSaving={isSaving}
									onToggleKey={toggleKey}
									onToggleModule={toggleModule}
									onToggleCollapsed={toggleCollapsed}
								/>
							))}
						</Matrix.Column>
					))}
				</Matrix.Root>
			) : null}

			{groups.length > 0 &&
			visibleGroups.length === 0 &&
			filterNeedle.length > 0 ? (
				<p
					className="py-6 text-center text-sm text-muted-foreground"
					role="status"
				>
					{t('no-matching-permissions')}
				</p>
			) : null}
		</div>
	);
};
