import { IconShield } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorKindState } from '~/components/error-views/error-kind-state';
import {
	type Narrowing,
	narrowingCause,
} from '~/components/list/list-narrowing';
import { NoResultState } from '~/components/list/no-result-state';
import { PinnedPager } from '~/components/list/pinned-chrome';
import type { QueryDisplayQuery } from '~/components/query-display';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTable } from '~/components/table/data-table';
import {
	DataTableCursorFooter,
	DataTablePage,
	DataTableToolbar,
	SELECTION_LOCKED_TITLE_KEY,
} from '~/components/table/data-table-chrome';
import {
	PreviousRowsProvider,
	PreviousRowsRegion,
} from '~/components/table/previous-rows';
import type { TableBodyState } from '~/components/table/table-body-state';
import { toListQuery } from '~/components/table/to-list-query';
import { useRetreatFromEmptyPage } from '~/components/table/use-retreat-from-empty-page';
import type { UseRowSelectionResult } from '~/components/table/use-row-selection';
import type { UseTableControllerResult } from '~/components/table/use-table-controller';
import { StateSurface } from '~/components/ui/state-surface';
import {
	STAFF_TENANT_ROLE_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import { resolveQueryError } from '~/lib/server/query-error-resolver';

import { RoleCard, RoleCardGridSkeleton } from './_role-card';
import { makeRolePhoneCard } from './_role-phone-card';
import type { StaffTenantRolesViewMode } from './_roles-search-params';

type RolesListBodyProps = {
	testId: string;
	tenantId: string;
	view: StaffTenantRolesViewMode;
	columns: ColumnDef<StaffTenantRoleRow>[];
	rows: StaffTenantRoleRow[];
	controller: UseTableControllerResult;
	selection: UseRowSelectionResult;
	bodyState: TableBodyState;
	query: QueryDisplayQuery;
	/** What narrows the list: zero rows then render "no results". */
	narrowing: Narrowing;
	nextCursor: string | null | undefined;
	onOpenRole: (roleId: string) => void;
	onEditRequest: (role: StaffTenantRoleRow) => void;
	onDeleteRequest: (role: StaffTenantRoleRow) => void;
	onToggleCardSelection: (roleId: string) => void;
	toolbarEnd: ReactNode;
};

/** What the card view shows in place of the cards while it loads, fails, or has nothing to list. */
const RolesCardStates = ({
	testId,
	bodyState,
	query,
	narrowing,
}: Pick<
	RolesListBodyProps,
	'testId' | 'bodyState' | 'query' | 'narrowing'
>) => {
	const { t } = useTranslation('common');
	// #2291: the card grid owns its error surface, so it resolves the same
	// one-error-state copy: 5xx retries, 403 has no Retry.
	const queryError = query.error ?? undefined;
	const resolvedError =
		queryError === undefined ? undefined : resolveQueryError(queryError, t);
	return (
		<>
			{bodyState === 'loading' ? (
				<RoleCardGridSkeleton testId={testId} />
			) : null}

			{bodyState === 'error' ? (
				<ErrorKindState
					scale="inline"
					panel
					kind={resolvedError?.kind}
					error={queryError}
					onRetry={() => void query.refetch()}
					testId={`${testId}-error`}
				/>
			) : null}

			{bodyState === 'empty' ? (
				<StateSurface
					title={t('list-empty-title')}
					description={t('tenant-roles-empty-description')}
					testId={`${testId}-empty`}
				/>
			) : null}

			{bodyState === 'no-match' ? (
				<NoResultState
					cause={narrowingCause(narrowing) ?? 'search'}
					onClear={narrowing.onClear}
					testId={`${testId}-no-match`}
					searchTestId={`${testId}-search`}
				/>
			) : null}
		</>
	);
};

type RolesCardViewProps = Omit<
	RolesListBodyProps,
	'view' | 'columns' | 'onOpenRole'
> & {
	mayDelete: boolean;
	isPrevious: boolean;
};

/** The card view of the tenant roles list: toolbar, the cards (or what stands
 * in for them), and the page buttons. */
const RolesCardView = ({
	testId,
	tenantId,
	rows,
	controller,
	selection,
	bodyState,
	query,
	narrowing,
	nextCursor,
	onEditRequest,
	onDeleteRequest,
	onToggleCardSelection,
	toolbarEnd,
	mayDelete,
	isPrevious,
}: RolesCardViewProps) => {
	const { t } = useTranslation('common');
	return (
		<DataTablePage>
			{(setToolbarHeight) => (
				<>
					<DataTableToolbar
						testId={testId}
						onHeightChange={setToolbarHeight}
						searchDraft={controller.search.draft}
						onSearchDraftChange={controller.search.onDraftChange}
						searchPlaceholder={t('search-roles')}
						disabled={selection.isSelectionMode}
						disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
						toolbarEnd={toolbarEnd}
					/>

					<RolesCardStates
						testId={testId}
						bodyState={bodyState}
						query={query}
						narrowing={narrowing}
					/>

					{bodyState === 'rows' ? (
						<PreviousRowsProvider value={isPrevious}>
							<PreviousRowsRegion
								rowsClassName="publy-role-card-grid"
								testId={`${testId}-rows`}
							>
								{rows.map((role) => (
									<RoleCard
										key={role.id}
										tenantId={tenantId}
										role={role}
										onEditRequest={onEditRequest}
										onDeleteRequest={onDeleteRequest}
										isSelected={Boolean(selection.rowSelection[role.id])}
										isSelectionMode={selection.isSelectionMode}
										onToggleSelect={
											mayDelete ? onToggleCardSelection : undefined
										}
									/>
								))}
							</PreviousRowsRegion>
							<PinnedPager>
								<DataTableCursorFooter
									testId={testId}
									pageIndex={controller.cursor.pageIndex}
									size={controller.size}
									pageRowCount={rows.length}
									onSizeChange={controller.onSizeChange}
									hasPreviousPage={controller.cursor.hasPreviousPage}
									hasNextPage={nextCursor != null}
									isPaginationPending={query.isFetching}
									onNextPage={() =>
										controller.cursor.onNextPage(nextCursor ?? undefined)
									}
									onPreviousPage={controller.cursor.onPreviousPage}
									disabled={selection.isSelectionMode}
									disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
								/>
							</PinnedPager>
						</PreviousRowsProvider>
					) : null}
				</>
			)}
		</DataTablePage>
	);
};

/** The table-or-cards region of the tenant roles list. Split out of the
 * route file for `react-doctor/no-giant-component`; markup is unchanged. */
export const RolesListBody = ({
	testId,
	tenantId,
	view,
	columns,
	rows,
	controller,
	selection,
	bodyState: settledBodyState,
	query,
	narrowing,
	nextCursor,
	onOpenRole,
	onEditRequest,
	onDeleteRequest,
	onToggleCardSelection,
	toolbarEnd,
}: RolesListBodyProps) => {
	const { t } = useTranslation('common');
	// Roles are only selected to be deleted: without that right, nothing is selectable.
	const mayDelete = useStaffRights().can(STAFF_TENANT_ROLE_PERMISSION.delete);
	// The table view's DataTable retreats on its own; only the cards do it here.
	useRetreatFromEmptyPage(
		view === 'table'
			? { ...controller.cursor, pageIndex: 0 }
			: controller.cursor,
		query,
		rows.length,
	);
	const list = toListQuery(query, rows.length);
	const bodyState = list.query.isPending ? 'loading' : settledBodyState;

	if (view === 'table') {
		return (
			<DataTable<StaffTenantRoleRow>
				testId={testId}
				ariaLabel={t('tenant-roles-table-aria-label')}
				columns={columns}
				phoneCard={makeRolePhoneCard({
					tenantId,
					t,
					openRole: onOpenRole,
					onEditRequest,
					onDeleteRequest,
				})}
				rows={rows}
				query={query}
				narrowing={narrowing}
				pagination={{
					pageIndex: controller.cursor.pageIndex,
					hasPreviousPage: controller.cursor.hasPreviousPage,
					hasNextPage: nextCursor != null,
					isPaginationPending: query.isFetching,
					onNextPage: () =>
						controller.cursor.onNextPage(nextCursor ?? undefined),
					onPreviousPage: controller.cursor.onPreviousPage,
				}}
				getRowLabel={(row) => row.name}
				emptyIcon={IconShield}
				emptyContent={t('tenant-roles-empty-description')}
				sort={controller.sort}
				onSortChange={controller.onSortChange}
				size={controller.size}
				onSizeChange={controller.onSizeChange}
				searchDraft={controller.search.draft}
				onSearchDraftChange={controller.search.onDraftChange}
				searchPlaceholder={t('search-roles')}
				selection={mayDelete ? selection : undefined}
				toolbarEnd={toolbarEnd}
			/>
		);
	}

	return (
		<RolesCardView
			testId={testId}
			tenantId={tenantId}
			rows={rows}
			controller={controller}
			selection={selection}
			bodyState={bodyState}
			query={query}
			narrowing={narrowing}
			nextCursor={nextCursor}
			onEditRequest={onEditRequest}
			onDeleteRequest={onDeleteRequest}
			onToggleCardSelection={onToggleCardSelection}
			toolbarEnd={toolbarEnd}
			mayDelete={mayDelete}
			isPrevious={list.isPrevious}
		/>
	);
};
