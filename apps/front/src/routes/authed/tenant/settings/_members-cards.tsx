import { IconMail, IconUsers, type TablerIcon } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { DataTableCursorFooter } from '~/components/table/data-table';
import {
	type UseCursorPaginationResult,
	useCursorPagination,
} from '~/components/table/use-cursor-pagination';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { PersonAvatar } from '~/components/ui/person-avatar';
import { StatusPill } from '~/components/ui/product-page';
import { StateSurface } from '~/components/ui/state-surface';
import { statusPillTone } from '~/components/ui/status-tone';
import { toStaffTenantInvitationRows } from '~/lib/query/staff-tenant-invitations';
import { toStaffTenantUserRows } from '~/lib/query/staff-tenant-users';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	useTenantMembersQuery,
	useTenantPendingInvitationsQuery,
} from '~/lib/query/tenant-members';
import { normalizeInvitationStatus } from '~/routes/authed/staff/invitations/list-helpers';
import {
	formatTenantUserAccessLabel,
	formatTenantUserStatusLabel,
} from '~/routes/authed/staff/tenants/$tenantId/_tenant-display';
import { formatShortDate } from '~/utils/format-time';

import { ReadOnlyBadge } from '../_workspace-page-parts';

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
const MembersList = <TPage extends CursorPage, TRow>({
	title,
	testId,
	icon: Icon,
	emptyTitle,
	emptyDescription,
	query,
	size,
	setSize,
	cursor,
	toRows,
	renderRow,
}: {
	title: string;
	testId: string;
	icon: TablerIcon;
	emptyTitle: string;
	emptyDescription: string;
	query: QueryDisplayQuery<TPage>;
	size: number;
	setSize: (next: number) => void;
	cursor: UseCursorPaginationResult;
	toRows: (page: TPage) => TRow[];
	renderRow: (row: TRow) => ReactNode;
}) => {
	return (
		<Card data-testid={testId}>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				<ReadOnlyBadge />
			</CardHeader>
			<CardContent>
				<QueryDisplay
					query={query}
					isEmpty={(page) => toRows(page).length === 0}
					EmptySlot={
						<StateSurface
							icon={Icon}
							title={emptyTitle}
							description={emptyDescription}
							testId={`${testId}-empty`}
						/>
					}
				>
					{({ data }) => {
						const rows = toRows(data);

						return (
							<>
								<ul className="divide-y divide-[color:var(--publy-row-border)]">
									{rows.map((row) => renderRow(row))}
								</ul>
								<DataTableCursorFooter
									testId={testId}
									variant="flat"
									pageIndex={cursor.pageIndex}
									size={size}
									onSizeChange={setSize}
									pageRowCount={rows.length}
									hasPreviousPage={cursor.hasPreviousPage}
									hasNextPage={data.nextCursor != null}
									isPaginationPending={query.isFetching}
									onNextPage={() =>
										cursor.advance(data.nextCursor ?? undefined)
									}
									onPreviousPage={cursor.retreat}
								/>
							</>
						);
					}}
				</QueryDisplay>
			</CardContent>
		</Card>
	);
};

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
			query={query}
			size={size}
			setSize={setSize}
			cursor={cursor}
			toRows={(page) => toStaffTenantUserRows(page.data)}
			renderRow={(row) => (
				<li key={row.id} className="flex items-center gap-3 py-2.5">
					<PersonAvatar
						name={row.displayName}
						avatarUrl={row.avatarUrl}
						size="sm"
					/>
					<div className="min-w-0 flex-1">
						<p className="truncate text-[13px] font-medium text-foreground">
							{row.displayName}
						</p>
						<p className="truncate text-xs text-muted-foreground">
							{row.email}
						</p>
					</div>
					<StatusPill tone="neutral">
						{formatTenantUserAccessLabel(row.isFullAccess, (key) =>
							t(`common:${key}`),
						)}
					</StatusPill>
					<StatusPill tone={statusPillTone(row.status)}>
						{formatTenantUserStatusLabel(row.status, (key) =>
							t(`common:${key}`),
						)}
					</StatusPill>
				</li>
			)}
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
			query={query}
			size={size}
			setSize={setSize}
			cursor={cursor}
			toRows={(page) => toStaffTenantInvitationRows(page.data)}
			renderRow={(row) => {
				// The API sends the enum name (`Pending`); translate a known,
				// lowercased status only, never the raw value.
				const status = normalizeInvitationStatus(row.status);

				return (
					<li key={row.id} className="flex items-center gap-3 py-2.5">
						<div className="min-w-0 flex-1">
							<p className="truncate text-[13px] font-medium text-foreground">
								{row.email}
							</p>
							<p className="truncate text-xs text-muted-foreground">
								{t('invited-by-on-expires', {
									name: row.invitedByName,
									date: row.expiresAt
										? formatShortDate(row.expiresAt, i18n.language)
										: '',
								})}
							</p>
						</div>
						<StatusPill tone={statusPillTone(status)}>
							{status === 'unknown'
								? t('common:status-unknown')
								: t(`common:invitation-status-${status}`)}
						</StatusPill>
					</li>
				);
			}}
		/>
	);
};
