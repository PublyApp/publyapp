import { IconUsers } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { searchNarrowing } from '~/components/list/list-narrowing';
import { DataTable } from '~/components/table/data-table';
import { useOffsetPageClamp } from '~/components/table/offset-pagination';
import { useTableController } from '~/components/table/use-table-controller';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	type StaffTenantRoleMemberRow,
	toStaffTenantRoleMemberRows,
	useStaffTenantRoleMembersQuery,
	useUnassignStaffTenantRoleUserMutation,
} from '~/lib/query/staff-tenant-roles';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { useCanAssignTenantRoleMembers } from './$roleId/_assign-permission';
import {
	ROLE_MEMBERS_DEFAULT_SIZE,
	ROLE_MEMBERS_DEFAULT_SORT,
	roleMembersQueries,
} from './$roleId/_preload-spec';
import { RoleMemberRowActions } from './_role-member-actions';
import { makeRoleMemberCard } from './_role-member-card';
import { makeRoleMemberColumns } from './_role-member-columns';

const EMPTY_SEARCH: TableSearchParams = {};

export const RoleMembersTab = ({
	tenantId,
	roleId,
	memberCount,
	onSessionExpired,
	onOpenMember,
}: {
	tenantId: string;
	roleId: string;
	memberCount: number;
	onSessionExpired: () => void;
	onOpenMember: (userId: string) => void;
}) => {
	const { t, i18n } = useTranslation(['common', 'staff-tenant-roles']);
	const [search, setSearch] = useState<TableSearchParams>(EMPTY_SEARCH);
	const [pendingRemove, setPendingRemove] =
		useState<StaffTenantRoleMemberRow | null>(null);
	const unassign = useUnassignStaffTenantRoleUserMutation();
	const canManage = useCanAssignTenantRoleMembers();
	const [pageIndex, setPageIndex] = useState(0);
	const controller = useTableController({
		search,
		onSearchChange: setSearch,
		defaultSort: ROLE_MEMBERS_DEFAULT_SORT,
		defaultSize: ROLE_MEMBERS_DEFAULT_SIZE,
	});
	const queries = roleMembersQueries({ tenantId, roleId, search });
	const membersQuery = useStaffTenantRoleMembersQuery(
		{
			...queries.roleMembers.variables,
			// The page index lives in React state: the loader warms page 0.
			pageIndex,
		},
		{ enabled: tenantId.length > 0 && roleId.length > 0 },
	);
	// A deliberate reset (tenant/role identity, search, sort, or size
	// change) must always win over a clamp derived from the destination
	// query's count - including an already-warm cached count, not just a
	// missing one (#999 review follow-up). `useOffsetPageClamp` is now a
	// pure derivation: it returns the value the pageIndex should hold, and
	// the caller commits it during render via React's documented
	// adjust-state-while-rendering pattern. That replaces the previous
	// `useEffect(setPageIndex(clamped))` pattern, which violated
	// no-pass-data-to-parent / no-pass-live-state-to-parent and
	// re-rendered the parent one frame late (#691). On the first render
	// the count is `undefined`, so no clamp fires; once the count lands
	// on a subsequent render, the in-render commit picks it up before the
	// next paint.
	const clampedPageIndex = useOffsetPageClamp({
		pageIndex,
		size: controller.size,
		count: membersQuery.data?.count,
		resetKeys: [
			tenantId,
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
	const rows = useMemo(
		() => toStaffTenantRoleMemberRows(membersQuery.data?.users),
		[membersQuery.data?.users],
	);
	const renderActions = canManage
		? (member: StaffTenantRoleMemberRow) => (
				<RoleMemberRowActions member={member} onRemove={setPendingRemove} />
			)
		: undefined;
	const columns = makeRoleMemberColumns(
		tenantId,
		t,
		i18n.language,
		renderActions,
	);

	const confirmRemove = async (): Promise<void> => {
		if (!pendingRemove) {
			return;
		}
		try {
			await unassign.mutateAsync({
				tenantId,
				roleId,
				userAccountId: pendingRemove.id,
			});
			setPendingRemove(null);
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
			}
		}
	};

	const totalCount = membersQuery.data?.count ?? 0;
	const hasNextPage = (pageIndex + 1) * controller.size < totalCount;

	return (
		<>
			{/* DataTable already renders its own `.publy-table-card` surface — no
			outer Card here, or it's a card inside a card (#978). */}
			<div className="flex min-h-0 flex-1 flex-col gap-4">
				<div className="shrink-0 flex flex-wrap items-center justify-between gap-3">
					<div className="space-y-1">
						<h2 className="text-lg font-semibold text-foreground">
							{t('members')}
							<span className="ml-2 publy-role-count-badge align-middle">
								{memberCount}
							</span>
						</h2>
						<p className="text-sm text-muted-foreground">
							{t('role-members-tab-description')}
						</p>
					</div>
				</div>

				<DataTable
					testId="staff-tenant-role-members-table"
					ariaLabel={t('role-members-table-aria-label')}
					columns={columns}
					phoneCard={makeRoleMemberCard(
						t,
						i18n.language,
						onOpenMember,
						renderActions,
					)}
					rows={rows}
					query={membersQuery}
					narrowing={searchNarrowing(controller.search)}
					pagination={{
						pageIndex: pageIndex,
						hasPreviousPage: pageIndex > 0,
						hasNextPage: hasNextPage,
						// Offset surface: the count is known once the query lands;
						// while it is in flight the label shows the bare range (#282).
						totalCount: membersQuery.data?.count,
						isPaginationPending:
							membersQuery.isFetching && !membersQuery.isPending,
						onNextPage: () => {
							if (hasNextPage) {
								setPageIndex((current) => current + 1);
							}
						},
						onPreviousPage: () => {
							if (pageIndex > 0) {
								setPageIndex((current) => Math.max(current - 1, 0));
							}
						},
					}}
					getRowLabel={(row) => row.displayName}
					emptyIcon={IconUsers}
					emptyTitle={t('role-members-empty-title')}
					emptyContent={t('role-members-empty-description')}
					sort={controller.sort}
					onSortChange={controller.onSortChange}
					size={controller.size}
					onSizeChange={controller.onSizeChange}
					searchDraft={controller.search.draft}
					onSearchDraftChange={controller.search.onDraftChange}
					searchPlaceholder={t('search-tenant-members')}
				/>
			</div>

			<ConfirmDialog
				isOpen={pendingRemove !== null}
				title={t('role-member-remove-title', {
					name: pendingRemove?.displayName ?? '',
				})}
				description={t('role-member-remove-description')}
				confirmLabel={t('role-member-remove')}
				isPending={unassign.isPending}
				tone="danger"
				onConfirm={() => void confirmRemove()}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						setPendingRemove(null);
					}
				}}
			/>
		</>
	);
};
