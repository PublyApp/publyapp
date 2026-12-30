import type { AddPanelSearchResult } from '@radandevist/radan-ui/add-panel';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
	ADD_PEOPLE_LIMIT,
	AddPeopleDrawer,
} from '~/components/add-panel/add-people-drawer';
import { toPersonItem } from '~/components/add-panel/person-item';
import type { AddPeopleFlow } from '~/components/add-panel/use-add-people-flow';
import {
	staffTenantRolesApi,
	toStaffTenantRoleMemberAssignmentMap,
	useBulkAssignStaffTenantRoleMembersMutation,
} from '~/lib/query/staff-tenant-roles';
import {
	staffTenantUsersApi,
	toStaffTenantUserRows,
} from '~/lib/query/staff-tenant-users';
import { formatTenantUserStatusLabel } from '~/lib/tenant-user-status';

import { useCanSeeTenantRoleHolders } from './_assign-permission';

type FindPeople = {
	tenantId: string;
	roleId: string;
	query: string;
	canSeeHolders: boolean;
	memberCount: number;
	t: (key: string) => string;
};

/** The list has no count: the organisation's member count stands in when more pages exist. */
const findPeople = async (
	queryClient: QueryClient,
	{ tenantId, roleId, query, canSeeHolders, memberCount, t }: FindPeople,
): Promise<AddPanelSearchResult> => {
	const list = await queryClient.query(
		staffTenantUsersApi.list.getFetchOptions({
			tenantId,
			q: query,
			size: ADD_PEOPLE_LIMIT,
			sortId: 'email',
			sortOrder: 'asc',
		}),
	);
	const rows = toStaffTenantUserRows(list.data);
	const holders =
		rows.length === 0 || !canSeeHolders
			? {}
			: toStaffTenantRoleMemberAssignmentMap(
					await queryClient.query(
						staffTenantRolesApi.memberAssignmentResolution.getFetchOptions({
							tenantId,
							roleId,
							userAccountIds: rows.map((row) => row.userAccountId),
							generation: 0,
						}),
					),
				);
	// A search has no count on this endpoint: infinity says « more than a page ».
	const more = query ? Infinity : Math.max(memberCount, rows.length + 1);
	return {
		items: rows.map((row) =>
			toPersonItem(
				{ ...row, id: row.userAccountId },
				holders[row.userAccountId] === true,
				row.status && row.status !== 'Active'
					? formatTenantUserStatusLabel(row.status, t)
					: undefined,
			),
		),
		total: list.nextCursor ? more : rows.length,
	};
};

export type AssignMembersDrawerProps = {
	tenantId: string;
	roleId: string;
	roleName: string;
	memberCount: number;
	assign: AddPeopleFlow;
	onSessionExpired: () => void;
};

export const AssignMembersDrawer = ({
	tenantId,
	roleId,
	roleName,
	memberCount,
	assign: flow,
	onSessionExpired,
}: AssignMembersDrawerProps) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const canSeeHolders = useCanSeeTenantRoleHolders();
	const assignMembers = useBulkAssignStaffTenantRoleMembersMutation();

	return (
		<AddPeopleDrawer
			roleName={roleName}
			flow={flow}
			notFoundReason={t('tenant-role-add-refused-not-found')}
			onSessionExpired={onSessionExpired}
			search={(query) =>
				findPeople(queryClient, {
					tenantId,
					roleId,
					query,
					canSeeHolders,
					memberCount,
					t,
				})
			}
			assign={async (userAccountIds) => {
				const result = await assignMembers.mutateAsync({
					tenantId,
					roleId,
					userAccountIds,
				});
				return (result?.failedItems ?? []).map((failed) => ({
					id: String(failed.userAccountId ?? ''),
					reason: failed.reason ?? '',
				}));
			}}
		/>
	);
};
