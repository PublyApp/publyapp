import type { AddPanelSearchResult } from '@radandevist/radan-ui/add-panel';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
	ADD_PEOPLE_LIMIT,
	AddPeopleDrawer,
} from '~/components/add-panel/add-people-drawer';
import { toPersonItem } from '~/components/add-panel/person-item';
import {
	staffTenantRolesApi,
	toStaffTenantRoleMemberAssignmentMap,
	useBulkAssignStaffTenantRoleMembersMutation,
} from '~/lib/query/staff-tenant-roles';
import {
	staffTenantUsersApi,
	toStaffTenantUserRows,
} from '~/lib/query/staff-tenant-users';

import { useCanSeeTenantRoleHolders } from './_assign-permission';
import type { AssignMembers } from './_use-assign-members';

type FindPeople = {
	tenantId: string;
	roleId: string;
	query: string;
	canSeeHolders: boolean;
	memberCount: number;
};

/** The members' list has no count: the page's member count stands in for it when more pages exist. */
const findPeople = async (
	queryClient: QueryClient,
	{ tenantId, roleId, query, canSeeHolders, memberCount }: FindPeople,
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
	let total = rows.length;
	if (list.nextCursor) {
		total = query ? rows.length + 1 : Math.max(memberCount, rows.length + 1);
	}
	return {
		// The role is given by membership (`userAccountId`), not by the person's own id.
		items: rows.map((row) =>
			toPersonItem(
				{ ...row, id: row.userAccountId },
				holders[row.userAccountId] === true,
			),
		),
		total,
	};
};

export type AssignMembersDrawerProps = {
	tenantId: string;
	roleId: string;
	roleName: string;
	memberCount: number;
	assign: AssignMembers;
	onSessionExpired: () => void;
};

/** The organisation role's « add members » panel: holders greyed, one bulk call per batch. */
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
