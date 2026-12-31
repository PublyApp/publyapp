import { IconPlus, IconUsers } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Narrowing } from '~/components/list/list-narrowing';
import type { QueryDisplayQuery } from '~/components/query-display';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTable } from '~/components/table/data-table';
import type { UseRowSelectionResult } from '~/components/table/use-row-selection';
import type { UseTableControllerResult } from '~/components/table/use-table-controller';
import { Button } from '~/components/ui/button';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { makeTenantUserCard } from './_users-phone-card';

export const TenantUsersTable = ({
	columns,
	rows,
	controller,
	selection,
	narrowing,
	query,
	nextCursor,
	onInvite,
	toolbarEnd,
	tenantId,
	onOpenUser,
	onSessionExpired,
}: {
	columns: ColumnDef<StaffTenantUserRow>[];
	rows: StaffTenantUserRow[];
	controller: UseTableControllerResult;
	selection: UseRowSelectionResult;
	narrowing: Narrowing;
	query: QueryDisplayQuery;
	nextCursor: string | undefined;
	/** Absent when the viewer may not invite into this organisation. */
	onInvite?: () => void;
	toolbarEnd: ReactNode;
	tenantId: string;
	onOpenUser: (userId: string) => void;
	onSessionExpired: () => void;
}) => {
	const { t } = useTranslation('common');

	return (
		<DataTable<StaffTenantUserRow>
			testId="staff-tenant-users-table"
			ariaLabel={t('tenant-users-table-aria-label')}
			columns={columns}
			phoneCard={makeTenantUserCard({
				tenantId,
				t,
				openUser: onOpenUser,
				onSessionExpired,
			})}
			rows={rows}
			query={query}
			narrowing={narrowing}
			pagination={{
				pageIndex: controller.cursor.pageIndex,
				hasPreviousPage: controller.cursor.hasPreviousPage,
				hasNextPage: nextCursor != null,
				isPaginationPending: query.isFetching,
				onNextPage: () => controller.cursor.onNextPage(nextCursor),
				onPreviousPage: controller.cursor.onPreviousPage,
			}}
			getRowLabel={(row) => row.displayName}
			emptyIcon={IconUsers}
			emptyTitle={t('tenant-users-empty-title')}
			emptyContent={t('tenant-users-empty-description')}
			emptyActions={
				onInvite ? (
					<Button type="button" size="sm" variant="outline" onClick={onInvite}>
						<IconPlus aria-hidden="true" className="size-[15px]" />
						{t('invite-people')}
					</Button>
				) : null
			}
			sort={controller.sort}
			onSortChange={controller.onSortChange}
			size={controller.size}
			onSizeChange={controller.onSizeChange}
			searchDraft={controller.search.draft}
			onSearchDraftChange={controller.search.onDraftChange}
			searchPlaceholder={t('search-tenant-members')}
			selection={selection}
			toolbarEnd={toolbarEnd}
		/>
	);
};
