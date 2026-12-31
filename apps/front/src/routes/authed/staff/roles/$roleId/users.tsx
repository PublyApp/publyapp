import { Tabs } from '@radandevist/radan-ui/tabs';
import { IconArrowLeft, IconSearchOff } from '@tabler/icons-react';
import { createFileRoute, Link } from '@tanstack/react-router';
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
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffRoleUsersApi,
	toStaffRoleUserRows,
	useStaffRoleUsersQuery,
} from '~/lib/query/staff-role-users';
import {
	selectStaffRoleCrumbName,
	staffRoleCrumbQuery,
	staffRolesApi,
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
	TableSearchWireParams,
} from '~/lib/url-state/table-search-params';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	buildListSelection,
	selectedListIds,
} from '../../_staff-list-selection';
import { useStaffTeamOverview } from '../../_staff-list-team';
import { AssignMembersCta } from './_assign-members-cta';
import { AssignMembersDrawer } from './_assign-members-drawer';
import { useCanUnassignStaffRoleMembers } from './_assign-permission';
import { useAssignMembers } from './_use-assign-members';
import { buildColumns } from './_users-columns';
import { StaffRoleUsersList } from './_users-list';
import {
	RoleDetailsError,
	RoleDetailsLoading,
	RoleUsersErrorContent,
} from './_users-page-states';

type RoleUsersWireSearch = TableSearchWireParams & { assign?: 1 };

const withAssignFlag =
	(isOpen: boolean) =>
	(previous: RoleUsersWireSearch): RoleUsersWireSearch => ({
		...previous,
		assign: isOpen ? 1 : undefined,
	});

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
			options: staffRolesApi.details,
			variables: { roleId },
		},
		// The caller's effective grants: the assign action needs two of them.
		permissions: {
			options: staffPermissionsApi.effective,
			variables: undefined,
		},
		users: {
			options: staffRoleUsersApi.users,
			variables: { roleId, q, sortId, sortOrder, pageIndex: 0, size },
		},
	};
};

const isSessionLost = (errors: unknown[]) =>
	errors.some((error) => error !== null && shouldLogoutForFailure(error));

const buildPageHandlers = ({
	hasNextPage,
	hasPreviousPage,
	setPageIndex,
}: {
	hasNextPage: boolean;
	hasPreviousPage: boolean;
	setPageIndex: (update: (current: number) => number) => void;
}) => ({
	onNextPage: () => {
		if (hasNextPage) {
			setPageIndex((current) => current + 1);
		}
	},
	onPreviousPage: () => {
		if (hasPreviousPage) {
			setPageIndex((current) => Math.max(current - 1, 0));
		}
	},
});

const StaffRoleUsersPage = () => {
	const navigate = Route.useNavigate();
	const { roleId } = Route.useParams();
	const routeSearch = Route.useSearch();
	const search = parseTableSearchParams(routeSearch as TableSearchParamInput);
	const { t } = useTranslation('common');
	const [pageIndex, setPageIndex] = useState(0);
	const [shouldLogout, setShouldLogout] = useState(false);
	const isAssignOpen = routeSearch.assign === 1;

	// Every list-state write keeps the drawer flag as it is when the write
	// lands (not as it was when the write was scheduled), so a filter change
	// never closes a drawer opened in between.
	const onSearchChange = useTableSearchNavigate(
		(options: { search: RoleUsersWireSearch; replace: boolean }) =>
			void navigate({
				...options,
				search: (previous: RoleUsersWireSearch): RoleUsersWireSearch => ({
					...options.search,
					...(previous.assign === 1 && { assign: 1 as const }),
				}),
				resetScroll: false,
			}),
		search,
		serializeTableSearchParams,
	);
	const queries = staffRoleUsersQueries({ roleId, search });
	const detailQuery = useStaffRoleDetailsQuery(queries.roleDetails.variables);
	// The API's answer for this viewer: it may give this role.
	const mayGive = toStaffRoleDetails(detailQuery.data)?.mayGive === true;
	const mayUnassign = useCanUnassignStaffRoleMembers(mayGive);
	const assign = useAssignMembers({
		isFlagOn: isAssignOpen,
		mayGive,
		onOpenChange: (isOpen) =>
			void navigate({
				search: withAssignFlag(isOpen),
				replace: !isOpen,
				resetScroll: false,
			}),
	});

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
	});
	const usersQuery = useStaffRoleUsersQuery(
		{
			...queries.users.variables,
			// The page index lives in React state: the loader warms page 0.
			pageIndex,
		},
		{ enabled: roleId.length > 0 },
	);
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

	const clampedPageIndex = useOffsetPageClamp({
		pageIndex,
		size: controller.size,
		count: usersQuery.data?.count,
		resetKeys: [
			roleId,
			controller.search.committed,
			controller.sort.id,
			controller.sort.order,
			controller.size,
		],
	});
	if (clampedPageIndex !== pageIndex) {
		setPageIndex(clampedPageIndex);
	}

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
	const usersError = usersQuery.error;
	if (shouldLogout || isSessionLost([detailError, usersError])) {
		return <LogoutRedirect />;
	}

	const notFoundNode = (
		<AppErrorView
			icon={IconSearchOff}
			code={t('error-404-code')}
			title={t('staff-role-not-found')}
			description={t('staff-role-payload-empty')}
			testId="staff-role-users-empty"
		/>
	);

	const totalCount = usersQuery.data?.count ?? null;
	const hasPreviousPage = pageIndex > 0;
	const hasNextPage =
		totalCount !== null && (pageIndex + 1) * controller.size < totalCount;
	const { onNextPage, onPreviousPage } = buildPageHandlers({
		hasNextPage,
		hasPreviousPage,
		setPageIndex,
	});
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
						className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-6"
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
									<AssignMembersCta assign={assign} />
								</div>
							</div>
						</div>

						<Tabs value="users" className="flex-1">
							<Tabs.List
								variant="underline"
								aria-label={t('staff-role-sections')}
								className="shrink-0"
							>
								<Tabs.Tab
									value="basics"
									render={
										<Link to="/staff/roles/$roleId" params={{ roleId }} />
									}
								>
									{t('basics')}
								</Tabs.Tab>
								<Tabs.Tab
									value="users"
									render={
										<Link to="/staff/roles/$roleId/users" params={{ roleId }} />
									}
								>
									{t('users')}
									<Tabs.Count>{totalCount ?? DASH}</Tabs.Count>
								</Tabs.Tab>
							</Tabs.List>

							<Tabs.Panel value="users" className="flex flex-1 flex-col gap-4">
								<StaffRoleUsersList
									roleId={roleId}
									rows={rows}
									columns={columns}
									totalCount={totalCount}
									pageIndex={pageIndex}
									size={controller.size}
									hasPreviousPage={hasPreviousPage}
									hasNextPage={hasNextPage}
									query={usersQuery}
									errorContent={<RoleUsersErrorContent error={usersError} />}
									q={search.q ?? ''}
									sorting={toSortingState(controller.sort)}
									selection={listSelection}
									rowSelection={selection}
									mayChangeMembers={mayUnassign}
									selectedIds={selectedIds}
									counts={team.counts}
									onSearch={(next) => {
										if (selection.selectedCount > 0) {
											return;
										}
										onSearchChange({ q: next, cursor: undefined });
										setPageIndex(0);
									}}
									onSortingChange={(next) =>
										controller.onSortChange(fromSortingState(next))
									}
									onClearSelection={selection.clearSelection}
									onSelectAllVisible={() =>
										selection.onSelectionChange(
											new Set(rows.map((row) => row.id)),
										)
									}
									onSessionExpired={onSessionExpired}
									onPageSizeChange={(nextSize) => {
										setPageIndex(0);
										controller.onSizeChange(nextSize);
									}}
									onNextPage={onNextPage}
									onPreviousPage={onPreviousPage}
									onOpen={(row) =>
										void navigate({
											to: '/staff/staff-users/$userId',
											params: { userId: row.id },
										})
									}
									onTeamSelect={navigateToTeam}
								/>
							</Tabs.Panel>
						</Tabs>
						<AssignMembersDrawer
							roleId={roleId}
							roleName={details.name}
							assign={assign}
							onSessionExpired={onSessionExpired}
						/>
					</div>
				) : (
					notFoundNode
				)
			}
		</QueryDisplay>
	);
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
	validateSearch: (search): RoleUsersWireSearch => ({
		...validateTableSearchParams(search as TableSearchParamInput),
		...(search.assign === 1 && { assign: 1 as const }),
	}),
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
