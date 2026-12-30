import type { AddPanelSearchResult } from '@radandevist/radan-ui/add-panel';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
	ADD_PEOPLE_LIMIT,
	AddPeopleDrawer,
} from '~/components/add-panel/add-people-drawer';
import { toPersonItem } from '~/components/add-panel/person-item';
import {
	staffRoleUsersApi,
	toStaffRoleAssignedIds,
	useBulkAssignStaffRoleUsersMutation,
} from '~/lib/query/staff-role-users';
import { staffUsersApi, toStaffUserRows } from '~/lib/query/staff-users';

import { useCanSeeStaffRoleHolders } from './_assign-permission';
import type { AssignMembers } from './_use-assign-members';

type FindPeople = {
	roleId: string;
	query: string;
	canSeeHolders: boolean;
	suspendedLabel: string;
};

const findPeople = async (
	queryClient: QueryClient,
	{ roleId, query, canSeeHolders, suspendedLabel }: FindPeople,
): Promise<AddPanelSearchResult> => {
	const list = await queryClient.query(
		staffUsersApi.list.getFetchOptions({
			q: query,
			size: ADD_PEOPLE_LIMIT,
			sortId: 'first_name',
			sortOrder: 'asc',
		}),
	);
	const rows = toStaffUserRows(list.data);
	const holders =
		rows.length === 0 || !canSeeHolders
			? new Set<string>()
			: toStaffRoleAssignedIds(
					await queryClient.query(
						staffRoleUsersApi.assignments.getFetchOptions({
							roleId,
							userIds: rows.map((row) => row.id),
						}),
					),
				);
	return {
		items: rows.map((row) =>
			toPersonItem(
				row,
				holders.has(row.id),
				row.status === 'Suspended' ? suspendedLabel : undefined,
			),
		),
		total: list.totalCount ?? rows.length,
	};
};

export type AssignMembersDrawerProps = {
	roleId: string;
	roleName: string;
	assign: AssignMembers;
	onSessionExpired: () => void;
};

/** The staff role's « add members » panel: holders greyed, one bulk call per batch. */
export const AssignMembersDrawer = ({
	roleId,
	roleName,
	assign: flow,
	onSessionExpired,
}: AssignMembersDrawerProps) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const canSeeHolders = useCanSeeStaffRoleHolders();
	const assignUsers = useBulkAssignStaffRoleUsersMutation();

	return (
		<AddPeopleDrawer
			roleName={roleName}
			flow={flow}
			notFoundReason={t('staff-role-add-refused-not-found')}
			onSessionExpired={onSessionExpired}
			search={(query) =>
				findPeople(queryClient, {
					roleId,
					query,
					canSeeHolders,
					suspendedLabel: t('status-suspended'),
				})
			}
			assign={async (userIds) => {
				const result = await assignUsers.mutateAsync({ roleId, userIds });
				return (result?.failedItems ?? []).map((failed) => ({
					id: String(failed.userId ?? ''),
					reason: failed.reason ?? '',
				}));
			}}
		/>
	);
};
