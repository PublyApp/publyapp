import { IconArrowLeft, IconSearchOff } from '@tabler/icons-react';
import { createFileRoute, Link } from '@tanstack/react-router';
import type { SortingState } from '@tanstack/react-table';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { useOffsetPageClamp } from '~/components/table/offset-pagination';
import {
	fromSortingState,
	toSortingState,
} from '~/components/table/sort-descriptor';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	useTableController,
} from '~/components/table/use-table-controller';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import { staffJobPermissionsQueryOptions } from '~/lib/query/staff-jobs';
import {
	staffRoleUsersQueryOptions,
	toStaffRoleUserRows,
	useStaffRoleUsersQuery,
} from '~/lib/query/staff-role-users';
import {
	selectStaffRoleCrumbName,
	staffRoleCrumbQuery,
	staffRoleDetailsQueryOptions,
	toStaffRoleDetails,
	useStaffRoleDetailsQuery,
} from '~/lib/query/staff-roles';
import {
	parseTableSearchParams,
	serializeTableSearchParams,
	validateTableSearchParams,
} from '~/lib/url-state/table-search-params';
import type {
	TableSearchParamInput,
	TableSearchParams,
} from '~/lib/url-state/table-search-params';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	buildListSelection,
	selectedListIds,
} from '../../_staff-list-selection';
import { useStaffTeamOverview } from '../../_staff-list-team';
import { useCanAssignStaffRoleMembers } from './_assign-permission';
import { buildColumns } from './_users-columns';
import { StaffRoleUsersList } from './_users-list';
import {
	RoleDetailsError,
	RoleDetailsLoading,
	RoleUsersErrorContent,
} from './_users-page-states';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DASH = '—';
const DEFAULT_SIZE = 100;

/** The page's two queries, declared once: the loader warms them and the page
 * reads the same variables. The page index lives in React state, so the loader
 * warms the first page (decision 4). */
const staffRoleUsersQueries = ({
	roleId,
	search,
}: {
	roleId: string;
	search: TableSearchParams;
}) => {
	const { q, sortId, sortOrder, size } = buildTableApiVariables(
		search,
		DEFAULT_SORT,
		DEFAULT_SIZE,
	);

	return {
		roleDetails: {
			options: staffRoleDetailsQueryOptions,
			variables: { roleId },
		},
		// The caller's effective grants: the assign action needs two of them.
		permissions: {
			options: staffJobPermissionsQueryOptions,
			variables: {},
		},
		users: {
			options: staffRoleUsersQueryOptions,
			variables: { roleId, q, sortId, sortOrder, pageIndex: 0, size },
		},
	};
};

const StaffRoleUsersPage = () => {
	const navigate = Route.useNavigate();
	const { roleId } = Route.useParams();
	const search = parseTableSearchParams(
		Route.useSearch() as TableSearchParamInput,
	);
	const { t } = useTranslation('common');
	const [pageIndex, setPageIndex] = useState(0);
	const [shouldLogout, setShouldLogout] = useState(false);

	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeTableSearchParams,
	);
	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
	});
	const queries = staffRoleUsersQueries({ roleId, search });
	const detailQuery = useStaffRoleDetailsQuery(queries.roleDetails.variables);
	const usersQuery = useStaffRoleUsersQuery(
		{
			...queries.users.variables,
			// The page index lives in React state: the loader warms page 0.
			pageIndex,
		},
		{ enabled: roleId.length > 0 },
	);
	const canAssign = useCanAssignStaffRoleMembers();
	const team = useStaffTeamOverview();
	const rows = toStaffRoleUserRows(usersQuery.data?.users);
	const columns = useMemo(() => buildColumns(t), [t]);
	const details = toStaffRoleDetails(detailQuery.data);
	const selection = useRowSelection(rows.map((row) => row.id));
	const listSelection = buildListSelection(
		rows,
		selection,
		controller.search.resetDraftToCommitted,
	);
	const selectedIds = selectedListIds(rows, selection);
	const table = useRoleUsersTableState({
		controller,
		search,
		onSearchChange,
		rows,
		selection,
		pageIndex,
		setPageIndex,
		count: usersQuery.data?.count,
		resetKeys: [
			roleId,
			controller.search.committed,
			controller.sort.id,
			controller.sort.order,
			controller.size,
		],
	});

	const onSessionExpired = useCallback(
		() => setShouldLogout(true),
		[setShouldLogout],
	);
	const navigateToTeam = useCallback(
		(
			toBe:
				| '/staff/staff-users'
				| '/staff/invitations'
				| '/staff/roles'
				| '/staff/audit-logs',
		) => {
			void navigate({ to: toBe });
		},
		[navigate],
	);

	const detailError = detailQuery.error;
	if (detailError !== null && shouldLogoutForFailure(detailError)) {
		return <LogoutRedirect />;
	}

	const usersError = usersQuery.error;
	if (usersError !== null && shouldLogoutForFailure(usersError)) {
		return <LogoutRedirect />;
	}

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	const notFoundNode = (
		<AppErrorView
			icon={<IconSearchOff aria-hidden="true" className="size-7" />}
			code={t('error-404-code')}
			title={t('staff-role-not-found')}
			description={t('staff-role-payload-empty')}
			testId="staff-role-users-empty"
		/>
	);

	const totalCount = table.totalCount;
	return (
		<QueryDisplay
			query={detailQuery}
			LoadingSlot={<RoleDetailsLoading />}
			ErrorSlot={
				<RoleDetailsError
					error={detailError}
					onRetry={() => void detailQuery.refetch()}
				/>
			}
			EmptySlot={notFoundNode}
		>
			{() =>
				details ? (
					<div
						className="mx-auto flex h-full w-full max-w-5xl min-h-0 flex-col gap-6"
						data-testid="staff-role-users-page"
					>
						<div className="shrink-0 space-y-4">
							<div className="space-y-2">
								<Link to="/staff/roles" className="publy-back-link">
									<IconArrowLeft aria-hidden="true" className="size-3" />
									{t('back-to-staff-roles')}
								</Link>
								<div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
									<div className="space-y-2">
										<p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
											{t('staff-role')}
										</p>
										<h1 className="text-3xl font-semibold tracking-tight text-foreground">
											{details.name}
										</h1>
										<p className="max-w-2xl text-sm text-muted-foreground">
											{t('assigned-users-for-this-staff-role')}
										</p>
									</div>
								</div>
							</div>
						</div>

						<Tabs value="users" className="min-h-0 flex-1">
							<TabsList
								variant="line"
								aria-label={t('staff-role-sections')}
								className="shrink-0"
							>
								<TabsTrigger
									value="basics"
									render={
										<Link to="/staff/roles/$roleId" params={{ roleId }} />
									}
								>
									{t('basics')}
								</TabsTrigger>
								<TabsTrigger value="users">
									{t('users')}
									<span className="ml-2 flex h-5 items-center rounded-[var(--publy-radius-chip)] bg-secondary px-2 text-xs font-medium text-secondary-foreground tabular-nums">
										{totalCount ?? DASH}
									</span>
								</TabsTrigger>
							</TabsList>

							<TabsContent
								value="users"
								className="publy-detail-tab-body min-h-0"
							>
								<StaffRoleUsersList
									roleId={roleId}
									canAssign={canAssign}
									rows={rows}
									columns={columns}
									totalCount={totalCount}
									pageIndex={table.pageIndex}
									size={controller.size}
									hasPreviousPage={table.hasPreviousPage}
									hasNextPage={table.hasNextPage}
									query={usersQuery}
									errorContent={<RoleUsersErrorContent error={usersError} />}
									q={search.q ?? ''}
									sorting={table.sorting}
									selection={listSelection}
									rowSelection={selection}
									selectedIds={selectedIds}
									counts={team.counts}
									onSearch={table.onSearch}
									onSortingChange={table.onSortingChange}
									onClearSelection={selection.clearSelection}
									onSelectAllVisible={table.onSelectAllVisible}
									onSessionExpired={onSessionExpired}
									onPageSizeChange={table.onPageSizeChange}
									onNextPage={table.onNextPage}
									onPreviousPage={table.onPreviousPage}
									onOpen={(row) =>
										void navigate({
											to: '/staff/staff-users/$userId',
											params: { userId: row.id },
										})
									}
									onTeamSelect={navigateToTeam}
								/>
							</TabsContent>
						</Tabs>
					</div>
				) : (
					notFoundNode
				)
			}
		</QueryDisplay>
	);
};

/** The list's table wiring: local offset page, sort and selection-safe search. */
const useRoleUsersTableState = ({
	controller,
	search,
	onSearchChange,
	rows,
	selection,
	pageIndex,
	setPageIndex,
	count,
	resetKeys,
}: {
	controller: ReturnType<typeof useTableController>;
	search: TableSearchParams;
	onSearchChange: (next: Partial<TableSearchParams>) => void;
	rows: ReturnType<typeof toStaffRoleUserRows>;
	selection: ReturnType<typeof useRowSelection>;
	pageIndex: number;
	setPageIndex: (next: number | ((current: number) => number)) => void;
	count: number | null | undefined;
	resetKeys: readonly unknown[];
}) => {
	const clampedPageIndex = useOffsetPageClamp({
		pageIndex,
		size: controller.size,
		count,
		resetKeys,
	});
	if (clampedPageIndex !== pageIndex) {
		setPageIndex(clampedPageIndex);
	}

	const totalCount = count ?? null;
	const hasPreviousPage = pageIndex > 0;
	const hasNextPage =
		totalCount !== null && (pageIndex + 1) * controller.size < totalCount;

	return {
		pageIndex,
		totalCount,
		hasPreviousPage,
		hasNextPage,
		sorting: toSortingState(controller.sort),
		onSortingChange: (next: SortingState) =>
			controller.onSortChange(fromSortingState(next)),
		onSearch: (next: string | undefined): void => {
			if (selection.selectedCount > 0) {
				return;
			}
			onSearchChange({ ...search, q: next, cursor: undefined });
			setPageIndex(0);
		},
		onPageSizeChange: (nextSize: number): void => {
			setPageIndex(0);
			controller.onSizeChange(nextSize);
		},
		onNextPage: (): void => {
			if (hasNextPage) {
				setPageIndex((current) => current + 1);
			}
		},
		onPreviousPage: (): void => {
			if (hasPreviousPage) {
				setPageIndex((current) => Math.max(current - 1, 0));
			}
		},
		onSelectAllVisible: (): void =>
			selection.onSelectionChange(new Set(rows.map((row) => row.id))),
	};
};

export const Route = createFileRoute(
	'/_authed-layout/staff/roles/$roleId/users',
)({
	staticData: {
		pageOwnsSecondaryPanel: true,
		crumbs: (params) => [
			{ kind: 'label', labelKey: 'nav-staff-roles', to: '/staff/roles' },
			{
				kind: 'entity',
				to: `/staff/roles/${params.roleId}`,
				query: staffRoleCrumbQuery,
				select: selectStaffRoleCrumbName,
			},
			{ kind: 'label', labelKey: 'common:users' },
		],
	},
	validateSearch: (search) =>
		validateTableSearchParams(search as TableSearchParamInput),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps, params }) => {
		preloadRouteQueries(
			context.queryClient,
			staffRoleUsersQueries({
				roleId: params.roleId,
				search: parseTableSearchParams(deps as TableSearchParamInput),
			}),
		);
	},
	component: StaffRoleUsersPage,
});
