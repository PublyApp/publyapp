import { IconMail, IconUsers, type TablerIcon } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTable } from '~/components/table/data-table';
import {
	type UseCursorPaginationResult,
	useCursorPagination,
} from '~/components/table/use-cursor-pagination';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { StateSurface } from '~/components/ui/state-surface';
import { toStaffTenantInvitationRows } from '~/lib/query/staff-tenant-invitations';
import { toStaffTenantUserRows } from '~/lib/query/staff-tenant-users';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	useTenantMembersQuery,
	useTenantPendingInvitationsQuery,
} from '~/lib/query/tenant-members';

import { ReadOnlyBadge } from '../_workspace-page-parts';
import { makeInvitationColumns, makeMemberColumns } from './_members-columns';
import { MembersTableSkeleton } from './_members-skeleton';

/** The lists have no sort control; the table still wants a sort state. */
const NO_SORT = {
	id: TENANT_MEMBERS_SORT.sortId,
	order: TENANT_MEMBERS_SORT.sortOrder,
};

type CursorPage = { nextCursor?: string | null };

/** Local page size + cursor stack; the tenant switch resets the stack. */
const useCursorState = (tenantId: string | null) => {
	const [size, setSize] = useState(TENANT_MEMBERS_PAGE_SIZE);
	const cursor = useCursorPagination({
		...TENANT_MEMBERS_SORT,
		size,
		// A tenant switch must never replay a cursor minted for another tenant.
		scopeKey: tenantId ?? '',
	});

	return { size, setSize, cursor };
};

/** Read-only list card shared by the roster and the pending invitations. */
const MembersList = <TPage extends CursorPage, TRow extends { id: string }>({
	title,
	testId,
	icon: Icon,
	emptyTitle,
	emptyDescription,
	tableLabel,
	query,
	size,
	setSize,
	cursor,
	toRows,
	columns,
}: {
	title: string;
	testId: string;
	icon: TablerIcon;
	emptyTitle: string;
	emptyDescription: string;
	tableLabel: string;
	query: QueryDisplayQuery<TPage>;
	size: number;
	setSize: (next: number) => void;
	cursor: UseCursorPaginationResult;
	toRows: (page: TPage) => TRow[];
	columns: ColumnDef<TRow>[];
}) => (
	<Card data-testid={testId}>
		<CardHeader>
			<CardTitle>{title}</CardTitle>
			<ReadOnlyBadge />
		</CardHeader>
		<CardContent>
			<QueryDisplay
				query={query}
				isEmpty={(page) => toRows(page).length === 0}
				LoadingSlot={<MembersTableSkeleton testId={`${testId}-skeleton`} />}
				EmptySlot={
					<StateSurface
						icon={Icon}
						title={emptyTitle}
						description={emptyDescription}
						testId={`${testId}-empty`}
					/>
				}
			>
				{({ data }) => (
					<DataTable
						testId={`${testId}-table`}
						ariaLabel={tableLabel}
						columns={columns}
						rows={toRows(data)}
						query={query}
						hasActiveSearch={false}
						pagination={{
							pageIndex: cursor.pageIndex,
							hasPreviousPage: cursor.hasPreviousPage,
							hasNextPage: data.nextCursor != null,
							isPaginationPending: query.isFetching,
							onNextPage: () => cursor.advance(data.nextCursor ?? undefined),
							onPreviousPage: cursor.retreat,
						}}
						getRowLabel={(row) => row.id}
						sort={NO_SORT}
						onSortChange={() => {}}
						size={size}
						onSizeChange={setSize}
					/>
				)}
			</QueryDisplay>
		</CardContent>
	</Card>
);

export const TeamMembersCard = ({ tenantId }: { tenantId: string | null }) => {
	const { t } = useTranslation(['settings', 'common']);
	const { size, setSize, cursor } = useCursorState(tenantId);
	const query = useTenantMembersQuery({
		tenantId,
		cursor: cursor.cursor,
		size,
		...TENANT_MEMBERS_SORT,
	});

	return (
		<MembersList
			title={t('common:team-members')}
			testId="tenant-settings-team-members"
			icon={IconUsers}
			emptyTitle={t('team-members-empty-title')}
			emptyDescription={t('team-members-empty-description')}
			tableLabel={t('team-members-table-aria-label')}
			query={query}
			size={size}
			setSize={setSize}
			cursor={cursor}
			toRows={(page) => toStaffTenantUserRows(page.data)}
			columns={makeMemberColumns(t)}
		/>
	);
};

export const PendingInvitationsCard = ({
	tenantId,
}: {
	tenantId: string | null;
}) => {
	const { t, i18n } = useTranslation(['settings', 'common']);
	const { size, setSize, cursor } = useCursorState(tenantId);
	const query = useTenantPendingInvitationsQuery({
		tenantId,
		cursor: cursor.cursor,
		size,
		...TENANT_MEMBERS_SORT,
	});

	return (
		<MembersList
			title={t('common:pending-invitations')}
			testId="tenant-settings-pending-invitations"
			icon={IconMail}
			emptyTitle={t('pending-invitations-empty-title')}
			emptyDescription={t('pending-invitations-empty-description')}
			tableLabel={t('pending-invitations-table-aria-label')}
			query={query}
			size={size}
			setSize={setSize}
			cursor={cursor}
			toRows={(page) => toStaffTenantInvitationRows(page.data)}
			columns={makeInvitationColumns(t, i18n.language)}
		/>
	);
};
