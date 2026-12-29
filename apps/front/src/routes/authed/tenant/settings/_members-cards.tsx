import { IconMail, IconUsers, type TablerIcon } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NO_NARROWING } from '~/components/list/list-narrowing';
import type { QueryDisplayQuery } from '~/components/query-display';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTable } from '~/components/table/data-table';
import type { DataTablePhoneCard } from '~/components/table/data-table-phone-card';
import {
	type UseCursorPaginationResult,
	useCursorPagination,
} from '~/components/table/use-cursor-pagination';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import { usePermissions } from '~/lib/permissions/use-permissions';
import { toCurrentUser, useCurrentUserQuery } from '~/lib/query/auth';
import { toStaffTenantInvitationRows } from '~/lib/query/staff-tenant-invitations';
import { toStaffTenantUserRows } from '~/lib/query/staff-tenant-users';
import {
	TENANT_MEMBERS_PAGE_SIZE,
	TENANT_MEMBERS_SORT,
	useTenantMembersQuery,
	useTenantPendingInvitationsQuery,
} from '~/lib/query/tenant-members';

import { ReadOnlyBadge } from '../_workspace-page-parts';
import { ChangeMemberRolesDrawer } from './_change-member-roles-drawer';
import { InvitationRowActions } from './_invitation-row-actions';
import {
	canActOnInvitations,
	canActOnMembers,
	canChangeMemberRoles,
	type MemberActor,
} from './_member-action-availability';
import { MemberRowActions } from './_member-row-actions';
import {
	makeInvitationColumns,
	makeMemberColumns,
	type RenderInvitationActions,
	type RenderMemberActions,
} from './_members-columns';
import { makeInvitationCard, makeMemberCard } from './_members-phone-cards';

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

/** Table shared by the roster and the pending invitations; read-only unless told otherwise. */
const MembersList = <TPage extends CursorPage, TRow extends { id: string }>({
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
	phoneCard,
	isReadOnly,
}: {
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
	phoneCard: (row: TRow) => DataTablePhoneCard;
	isReadOnly: boolean;
}) => {
	// A removal can empty the last page: step back rather than strand the user.
	const isEmptyPage =
		query.data !== undefined &&
		!query.isFetching &&
		toRows(query.data).length === 0;
	const { hasPreviousPage, retreat } = cursor;
	useEffect(() => {
		if (isEmptyPage && hasPreviousPage) {
			retreat();
		}
	}, [isEmptyPage, hasPreviousPage, retreat]);

	return (
		<div className={isReadOnly ? 'pt-3' : undefined} data-testid={testId}>
			{isReadOnly ? <ReadOnlyBadge /> : null}
			<DataTable
				testId={`${testId}-table`}
				ariaLabel={tableLabel}
				columns={columns}
				phoneCard={phoneCard}
				rows={query.data ? toRows(query.data) : []}
				query={query}
				narrowing={NO_NARROWING}
				pagination={{
					pageIndex: cursor.pageIndex,
					hasPreviousPage: cursor.hasPreviousPage,
					hasNextPage: query.data?.nextCursor != null,
					isPaginationPending: query.isFetching,
					onNextPage: () => cursor.advance(query.data?.nextCursor ?? undefined),
					onPreviousPage: cursor.retreat,
				}}
				getRowLabel={(row) => row.id}
				emptyIcon={Icon}
				emptyTitle={emptyTitle}
				emptyContent={emptyDescription}
				sort={NO_SORT}
				onSortChange={() => {}}
				size={size}
				onSizeChange={setSize}
			/>
		</div>
	);
};

export const TeamMembersCard = ({
	tenantId,
	tenantName,
	changeRolesUserId,
	onChangeRolesUserChange,
}: {
	tenantId: string | null;
	tenantName: string | null;
	/** The member whose roles the open drawer edits (`?roles=<userId>`). */
	changeRolesUserId: string | undefined;
	onChangeRolesUserChange: (userId?: string, replace?: boolean) => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const { status, can, hasFullAccess } = usePermissions();
	// preload-exempt: session-stable current user (staleTime Infinity), already fetched by the shell
	const currentUser = toCurrentUser(useCurrentUserQuery().data);
	const { size, setSize, cursor } = useCursorState(tenantId);
	const query = useTenantMembersQuery({
		tenantId,
		cursor: cursor.cursor,
		size,
		...TENANT_MEMBERS_SORT,
	});
	// No menu until the current user is known: the own row must never get one.
	const actor: MemberActor | null =
		currentUser === null
			? null
			: { userId: currentUser.id, isFullAccess: hasFullAccess, can };
	const rows = query.data ? toStaffTenantUserRows(query.data.data) : [];
	// Only a member of the loaded page can be edited from here.
	const roleTarget = rows.find((row) => row.id === changeRolesUserId) ?? null;
	// `can` answers false until the permissions load: wait, or a valid link is refused.
	const isReady =
		query.data !== undefined && !query.isFetching && status !== 'pending';
	const renderActions: RenderMemberActions | undefined =
		actor !== null && canActOnMembers(can) && tenantId !== null
			? (member) => (
					<MemberRowActions
						tenantId={tenantId}
						tenantName={tenantName}
						member={member}
						actor={actor}
						onChangeRoles={onChangeRolesUserChange}
					>
						<MemberRowActions.ChangeRoles />
						<MemberRowActions.Reactivate />
						<MemberRowActions.Suspend />
						<MemberRowActions.Separator />
						<MemberRowActions.Remove />
					</MemberRowActions>
				)
			: undefined;

	return (
		<>
			<MembersList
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
				isReadOnly={renderActions === undefined}
				columns={makeMemberColumns(t, renderActions)}
				phoneCard={makeMemberCard(t, renderActions)}
			/>
			{tenantId !== null && actor?.userId != null ? (
				<ChangeMemberRolesDrawer
					userId={changeRolesUserId}
					member={
						roleTarget !== null && canChangeMemberRoles(roleTarget, actor)
							? roleTarget
							: null
					}
					roster={isReady ? 'ready' : 'loading'}
					onUnavailable={() => {
						onChangeRolesUserChange(undefined, true);
						toastLocalMutationResult.info(t('member-roles-unavailable'));
					}}
					tenantId={tenantId}
					tenantName={tenantName ?? t('member-action-this-organization')}
					actorUserId={actor.userId}
					onOpenChange={(isOpen) => {
						if (!isOpen) {
							onChangeRolesUserChange(undefined);
						}
					}}
				/>
			) : null}
		</>
	);
};

export const PendingInvitationsCard = ({
	tenantId,
}: {
	tenantId: string | null;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const { can, hasFullAccess } = usePermissions();
	const { size, setSize, cursor } = useCursorState(tenantId);
	const query = useTenantPendingInvitationsQuery({
		tenantId,
		cursor: cursor.cursor,
		size,
		...TENANT_MEMBERS_SORT,
	});
	const renderActions: RenderInvitationActions | undefined =
		canActOnInvitations(can) && tenantId !== null
			? (invitation) => (
					<InvitationRowActions
						tenantId={tenantId}
						invitation={invitation}
						actor={{ can, hasFullAccess }}
					/>
				)
			: undefined;

	return (
		<MembersList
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
			columns={makeInvitationColumns(t, renderActions)}
			phoneCard={makeInvitationCard(t, renderActions)}
			isReadOnly={renderActions === undefined}
		/>
	);
};
