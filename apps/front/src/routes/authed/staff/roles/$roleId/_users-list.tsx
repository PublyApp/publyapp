import { IconUserPlus } from '@tabler/icons-react';
import type { SortingState } from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ListPage } from '~/components/list/list-page';
import type {
	ListColumn,
	ListFiltersValue,
	ListSelection,
} from '~/components/list/list-types';
import {
	DataTableCursorFooter,
	SELECTION_LOCKED_TITLE_KEY,
} from '~/components/table/data-table';
import { FloatingSelectionBar } from '~/components/table/floating-selection-bar';
import type { UseRowSelectionResult } from '~/components/table/use-row-selection';
import type {
	StaffRoleUserRow,
	useStaffRoleUsersQuery,
} from '~/lib/query/staff-role-users';

import { getUserDisplayName } from '@org/shared-ts/utils/user.utils';

import type { StaffTeamOverview } from '../../_staff-list-team';
import { buildStaffTeamPanelGroups } from '../../_staff-list-team';
import { AssignMembersDrawer } from './_assign-members-drawer';
import { RoleUsersListBulkActions } from './_users-bulk-actions';

const EMPTY_FILTERS: ListFiltersValue = {};

type StaffRoleUsersListProps = {
	roleId: string;
	/** The assign drawer; absent unless the caller holds both
	 * `roles.update_for_staff` and `users.list_for_staff`. */
	assign?: { isOpen: boolean; onOpenChange: (isOpen: boolean) => void };
	rows: StaffRoleUserRow[];
	columns: ListColumn<StaffRoleUserRow>[];
	totalCount: number | null;
	pageIndex: number;
	size: number;
	hasPreviousPage: boolean;
	hasNextPage: boolean;
	/** The users query; its loading/error state renders through `ListPage`. */
	query: ReturnType<typeof useStaffRoleUsersQuery>;
	/** Replaces the generic list error description (a 403 explanation). */
	errorContent?: ReactNode;
	q: string;
	sorting: SortingState;
	selection: ListSelection;
	rowSelection: UseRowSelectionResult;
	selectedIds: ReadonlySet<string>;
	counts: StaffTeamOverview['counts'];
	onSearch: (q: string | undefined) => void;
	onSortingChange: (next: SortingState) => void;
	onClearSelection: () => void;
	onSelectAllVisible: () => void;
	onSessionExpired: () => void;
	onPageSizeChange: (nextSize: number) => void;
	onNextPage: () => void;
	onPreviousPage: () => void;
	onOpen: (row: StaffRoleUserRow) => void;
	onTeamSelect: (
		path:
			| '/staff/staff-users'
			| '/staff/invitations'
			| '/staff/roles'
			| '/staff/audit-logs',
	) => void;
};

/** The role users inset list. Split out of the route so the page keeps its
 * data/error orchestration under the giant-component bound. */
export const StaffRoleUsersList = ({
	roleId,
	assign,
	rows,
	columns,
	totalCount,
	pageIndex,
	size,
	hasPreviousPage,
	hasNextPage,
	query,
	errorContent,
	q,
	sorting,
	selection,
	rowSelection,
	selectedIds,
	counts,
	onSearch,
	onSortingChange,
	onClearSelection,
	onSelectAllVisible,
	onSessionExpired,
	onPageSizeChange,
	onNextPage,
	onPreviousPage,
	onOpen,
	onTeamSelect,
}: StaffRoleUsersListProps) => {
	const { t } = useTranslation('common');
	const { isFetching } = query;

	return (
		<div className="flex flex-1 flex-col">
			<ListPage
				pageIndex={pageIndex}
				testId="staff-role-users-table"
				ariaLabel={t('assigned-staff-role-users')}
				title={t('users')}
				rows={rows}
				columns={columns}
				defaultColumns={['name', 'email', 'status']}
				lockedColumn="name"
				sorting={sorting}
				onSortingChange={onSortingChange}
				q={q}
				onSearch={onSearch}
				searchPlaceholder={t('search-staff-role-users')}
				filters={[]}
				filtersValue={EMPTY_FILTERS}
				onFiltersChange={() => undefined}
				countsKnown={false}
				count={totalCount}
				emptyText={t('no-users-assigned-to-role')}
				inset={{ description: t('staff-role-users-list-description') }}
				totals={() => new Map()}
				panelGroups={buildStaffTeamPanelGroups(
					t,
					'roles',
					counts,
					onTeamSelect,
				)}
				newAction={
					assign
						? {
								label: t('assign-staff-members'),
								icon: IconUserPlus,
								onSelect: () => assign.onOpenChange(true),
								variant: 'outline',
							}
						: undefined
				}
				onOpen={onOpen}
				openLabel={(row) =>
					t('list-open-row', {
						name: getUserDisplayName(row, t('no-email-address')),
					})
				}
				rowLabel={(row) => getUserDisplayName(row, t('no-email-address'))}
				mobileCard={(row) => ({
					title: getUserDisplayName(row, t('no-email-address')),
					sub: row.email,
				})}
				selection={selection}
				query={query}
				errorContent={errorContent}
				footer={
					rows.length > 0 ? (
						<DataTableCursorFooter
							testId="staff-role-users-table"
							pageIndex={pageIndex}
							size={size}
							onSizeChange={onPageSizeChange}
							pageRowCount={rows.length}
							totalCount={totalCount}
							hasPreviousPage={hasPreviousPage}
							hasNextPage={hasNextPage}
							isPaginationPending={isFetching && !query.isPending}
							onNextPage={onNextPage}
							onPreviousPage={onPreviousPage}
							disabled={selection.selectedIds.size > 0}
							disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
							variant="flat"
						/>
					) : null
				}
				bulkBar={
					<FloatingSelectionBar
						selectedCount={selection.selectedIds.size}
						visibleCount={rows.length}
						allVisibleSelected={
							rows.length > 0 && selectedIds.size === rows.length
						}
						onClear={onClearSelection}
						onSelectAllVisible={onSelectAllVisible}
					>
						<RoleUsersListBulkActions
							roleId={roleId}
							rows={rows}
							selection={rowSelection}
							onSessionExpired={onSessionExpired}
						/>
					</FloatingSelectionBar>
				}
			/>
			{assign ? (
				<AssignMembersDrawer
					roleId={roleId}
					isOpen={assign.isOpen}
					onOpenChange={assign.onOpenChange}
					onSessionExpired={onSessionExpired}
				/>
			) : null}
		</div>
	);
};
