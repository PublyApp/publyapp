import {
	IconChevronDown,
	IconChevronLeft,
	IconChevronRight,
	IconSearch,
} from '@tabler/icons-react';
import { useDeferredValue, useId, useState } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { renderFieldHelper } from '~/components/field/field-helper-text';
import QueryDisplay from '~/components/query-display';
import { useCursorPagination } from '~/components/table/use-cursor-pagination';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { FIELD_SURFACE } from '~/components/ui/field-surface';
import { Input } from '~/components/ui/input';
import { LoadingSpinner } from '~/components/ui/loading-spinner';
import {
	toStaffTenantRoleRows,
	useStaffTenantRolesQuery,
	type StaffTenantRoleRow,
} from '~/lib/query/staff-tenant-roles';
import { displayRoleName } from '~/lib/roles/display-role';
import { cn } from '~/lib/utils';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { INVITE_ROLE_PAGE_SIZE, inviteRolesQuery } from './_queries';

const getSelectorFailureMessage = (
	error: unknown,
	t: (key: string) => string,
): string =>
	getFailureMessage(toApiFailure(error), {
		fallback: t('unable-to-load-roles'),
	});

const toStringArray = (value: unknown): string[] => {
	if (Array.isArray(value)) {
		return value.filter((item): item is string => typeof item === 'string');
	}
	return [];
};

/** Resolves chip labels for selections whose rows are not on the currently
 * loaded page: roles are remembered from every page this session fetched,
 * so a renamed or default row keeps its translated display name. */
const buildKnownRoleLookup = (
	rows: StaffTenantRoleRow[],
	knownRoles: Map<string, StaffTenantRoleRow>,
): Map<string, StaffTenantRoleRow> => {
	const lookup = new Map(knownRoles);

	for (const row of rows) {
		lookup.set(row.id, row);
	}

	return lookup;
};

type RoleTranslate = ReturnType<typeof useTranslation>['t'];

const roleTriggerLabel = (
	t: RoleTranslate,
	isPending: boolean,
	selectedCount: number,
): string => {
	if (isPending) {
		return t('loading-roles');
	}
	if (selectedCount > 0) {
		return t('roles-selected-count', { count: selectedCount });
	}
	return t('select-roles');
};

const RoleCheckboxRows = ({
	rows,
	selectedIdSet,
	onToggle,
}: {
	rows: StaffTenantRoleRow[];
	selectedIdSet: Set<string>;
	onToggle: (roleId: string, checked: boolean) => void;
}) => {
	const { t } = useTranslation('common');
	return rows.map((role) => {
		const roleName = displayRoleName(role, t);

		return (
			<DropdownMenuCheckboxItem
				key={role.id}
				checked={selectedIdSet.has(role.id)}
				closeOnClick={false}
				showCheckbox
				onCheckedChange={(checked) => {
					onToggle(role.id, Boolean(checked));
				}}
			>
				<span className="min-w-0 flex-1 truncate" title={roleName}>
					{roleName}
				</span>
				{role.isDefault ? (
					<Badge variant="secondary">{t('default')}</Badge>
				) : null}
			</DropdownMenuCheckboxItem>
		);
	});
};

const nextSelection = (
	selectedIds: string[],
	roleId: string,
	checked: boolean,
): string[] =>
	checked
		? [...new Set([...selectedIds, roleId])]
		: selectedIds.filter((selectedId) => selectedId !== roleId);

const NoRolesMessage = () => {
	const { t } = useTranslation('common');
	return (
		<p className="px-3 py-2 text-[13px] text-muted-foreground">
			{t('no-roles-available')}
		</p>
	);
};

const RoleRows = ({
	rows,
	selectedIdSet,
	onToggle,
}: {
	rows: StaffTenantRoleRow[];
	selectedIdSet: Set<string>;
	onToggle: (roleId: string, checked: boolean) => void;
}) =>
	rows.length === 0 ? (
		<NoRolesMessage />
	) : (
		<RoleCheckboxRows
			rows={rows}
			selectedIdSet={selectedIdSet}
			onToggle={onToggle}
		/>
	);

const RoleSearchRow = ({
	value,
	onChange,
	isBusy,
}: {
	value: string;
	onChange: (value: string) => void;
	isBusy: boolean;
}) => {
	const { t } = useTranslation('common');
	return (
		<div className="flex items-center gap-2 px-2 py-1.5">
			<IconSearch
				aria-hidden="true"
				className="size-3.5 shrink-0 text-muted-foreground"
			/>
			<Input
				value={value}
				onChange={(event) => {
					onChange(event.target.value);
					// scopeKey change resets the cursor stack inside the
					// pagination hook; no manual reset needed here.
				}}
				placeholder={t('search')}
				aria-label={t('search-roles')}
				className="h-7 border-none bg-transparent shadow-none focus-visible:bg-transparent focus-visible:ring-0 md:h-7"
			/>
			{isBusy ? <LoadingSpinner /> : null}
		</div>
	);
};

const RoleList = ({
	rolesQuery,
	roles,
	selectedIdSet,
	onToggle,
}: {
	rolesQuery: ReturnType<typeof useStaffTenantRolesQuery>;
	roles: StaffTenantRoleRow[];
	selectedIdSet: Set<string>;
	onToggle: (roleId: string, checked: boolean) => void;
}) => {
	const { t } = useTranslation('common');
	const rows = (list: StaffTenantRoleRow[]) => (
		<RoleRows rows={list} selectedIdSet={selectedIdSet} onToggle={onToggle} />
	);
	return (
		<QueryDisplay
			query={rolesQuery}
			variant="inline"
			LoadingSlot={
				<p className="px-3 py-2 text-[13px] text-muted-foreground">
					{t('loading-roles')}
				</p>
			}
			EmptySlot={<NoRolesMessage />}
			// A failed refetch keeps the last good data (TanStack v5
			// flips `status: 'error'` without clearing `data`): the
			// parent kept rendering the loaded rows, so the held
			// envelope drives this slot too. On a first-load failure
			// `data` is undefined -> rows=[] -> the same «
			// no-roles-available » message as before.
			ErrorSlot={<>{rows(roles)}</>}
		>
			{({ data }) => rows(toStaffTenantRoleRows(data?.data))}
		</QueryDisplay>
	);
};

const RolePager = ({
	pagination,
	nextCursor,
	canAdvance,
}: {
	pagination: ReturnType<typeof useCursorPagination>;
	nextCursor: unknown;
	canAdvance: boolean;
}) => {
	const { t } = useTranslation('common');
	return (
		<div className="flex items-center justify-between border-t px-1 py-1">
			<Button
				type="button"
				variant="ghost"
				size="sm"
				disabled={!pagination.hasPreviousPage}
				onClick={pagination.retreat}
			>
				<IconChevronLeft aria-hidden="true" className="size-3.5" />
				{t('previous')}
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				disabled={!canAdvance}
				onClick={() => {
					if (typeof nextCursor === 'string') {
						pagination.advance(nextCursor);
					}
				}}
			>
				{t('next')}
				<IconChevronRight aria-hidden="true" className="size-3.5" />
			</Button>
		</div>
	);
};

const SelectedRoleChips = ({
	selectedIds,
	known,
}: {
	selectedIds: string[];
	known: Map<string, StaffTenantRoleRow>;
}) => {
	const { t } = useTranslation('common');
	if (selectedIds.length === 0) {
		return null;
	}
	return (
		<div className="flex flex-wrap gap-1.5">
			{selectedIds.map((selectedId) => {
				const knownRole = known.get(selectedId);

				return (
					<span
						key={selectedId}
						className="publy-detail-chip publy-detail-chip--outline"
					>
						{knownRole ? displayRoleName(knownRole, t) : selectedId}
					</span>
				);
			})}
		</div>
	);
};

const RoleTrigger = ({
	label,
	labelId,
	helperId,
	isDisabled,
	isPending,
	isInvalid,
}: {
	label: string;
	labelId: string;
	helperId: string | undefined;
	isDisabled: boolean;
	isPending: boolean;
	isInvalid: boolean;
}) => (
	<DropdownMenuTrigger
		render={
			<Button
				type="button"
				variant="outline"
				className={cn(
					FIELD_SURFACE,
					'h-11 w-full justify-between px-3 text-base font-normal md:h-10 md:text-sm dark:aria-invalid:focus-visible:ring-destructive',
				)}
				disabled={isDisabled}
				aria-labelledby={labelId}
				aria-invalid={isInvalid || undefined}
				aria-describedby={helperId}
			/>
		}
	>
		<span className="min-w-0 flex-1 truncate text-left">{label}</span>
		{isPending ? (
			<LoadingSpinner />
		) : (
			<IconChevronDown aria-hidden="true" className="size-3" />
		)}
	</DropdownMenuTrigger>
);

export const InviteRoleSelect = ({
	tenantId,
	name,
	label,
	isDisabled = false,
}: {
	tenantId: string;
	name: string;
	label: string;
	isDisabled?: boolean;
}) => {
	const { control } = useFormContext();
	const { t } = useTranslation('common');
	const labelId = useId();
	const helperId = `${labelId}-helper`;
	const [roleSearch, setRoleSearch] = useState('');
	const [knownRoles, setKnownRoles] = useState(
		() => new Map<string, StaffTenantRoleRow>(),
	);
	const deferredRoleSearch = useDeferredValue(roleSearch.trim());
	const isRoleSearchSettled = roleSearch.trim() === deferredRoleSearch;

	const rolePagination = useCursorPagination({
		sortId: 'name',
		sortOrder: 'asc',
		size: INVITE_ROLE_PAGE_SIZE,
		scopeKey: deferredRoleSearch,
	});
	const rolesQuery = useStaffTenantRolesQuery({
		...inviteRolesQuery(tenantId).variables,
		q: deferredRoleSearch || undefined,
		cursor: rolePagination.cursor,
	});
	const roles = toStaffTenantRoleRows(rolesQuery.data?.data);
	// The cursor sits on the result envelope; `data.data` is the item array.
	const nextCursor = rolesQuery.data?.nextCursor;
	const hasNextPage = typeof nextCursor === 'string' && nextCursor.length > 0;

	// Hoisted locals keep raw query flags out of the effect gate.
	const rolesIsPending = rolesQuery.isPending;
	const rolesIsError = rolesQuery.isError;
	const rolesError = rolesQuery.error;

	// Roles seen on any page are remembered; folded in while rendering (not in
	// an effect) so a chip label never lags one render behind its data.
	const mergedKnownRoles = buildKnownRoleLookup(roles, knownRoles);
	if (mergedKnownRoles.size !== knownRoles.size) {
		setKnownRoles(mergedKnownRoles);
	}

	// Fatal-error render gate (tenants.tsx pattern): a session-killing failure
	// short-circuits to <LogoutRedirect /> here, so the user is bounced
	// through the central 401 redirect rather than seeing a stale role
	// dropdown.
	if (rolesIsError && shouldLogoutForFailure(rolesError)) {
		return <LogoutRedirect />;
	}

	return (
		<Controller
			name={name}
			control={control}
			render={({ field, fieldState: { error } }) => {
				const selectedIds = toStringArray(field.value);
				// O(1) membership for the two per-role checks below instead of
				// an Array.includes scan per row (react-doctor/js-set-map-lookups).
				const selectedIdSet = new Set(selectedIds);
				const queryError = rolesIsError
					? getSelectorFailureMessage(rolesError, t)
					: '';
				const helper = error?.message ?? queryError;
				const isInvalid = Boolean(error || queryError);
				const triggerLabel = roleTriggerLabel(
					t,
					rolesIsPending,
					selectedIds.length,
				);

				const toggleRole = (roleId: string, checked: boolean) => {
					field.onChange(nextSelection(selectedIds, roleId, checked));
				};

				return (
					<div className="space-y-1.5">
						<p id={labelId} className="text-[13px] font-medium text-foreground">
							{label}
						</p>
						<DropdownMenu>
							<RoleTrigger
								label={triggerLabel}
								labelId={labelId}
								helperId={helper ? helperId : undefined}
								isDisabled={isDisabled || rolesIsPending}
								isPending={rolesIsPending}
								isInvalid={isInvalid}
							/>
							<DropdownMenuContent align="start" className="w-80">
								<RoleSearchRow
									value={roleSearch}
									onChange={setRoleSearch}
									isBusy={!isRoleSearchSettled || rolesIsPending}
								/>
								<RoleList
									rolesQuery={rolesQuery}
									roles={roles}
									selectedIdSet={selectedIdSet}
									onToggle={toggleRole}
								/>
								<RolePager
									pagination={rolePagination}
									nextCursor={nextCursor}
									canAdvance={
										hasNextPage && isRoleSearchSettled && !rolesIsPending
									}
								/>
							</DropdownMenuContent>
						</DropdownMenu>

						<SelectedRoleChips
							selectedIds={selectedIds}
							known={mergedKnownRoles}
						/>

						{renderFieldHelper({ helper, isInvalid, helperId })}
					</div>
				);
			}}
		/>
	);
};
