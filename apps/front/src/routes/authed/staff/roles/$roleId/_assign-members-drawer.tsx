import type {
	AddPanelItem,
	AddPanelResult,
	AddPanelSearchResult,
} from '@radandevist/radan-ui/add-panel';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AddPeoplePanel } from '~/components/add-panel/add-people-panel';
import { toPersonItem } from '~/components/add-panel/person-item';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	staffRoleUsersApi,
	toStaffRoleAssignedIds,
	useBulkAssignStaffRoleUsersMutation,
} from '~/lib/query/staff-role-users';
import { staffUsersApi, toStaffUserRows } from '~/lib/query/staff-users';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { useCanSeeStaffRoleHolders } from './_assign-permission';
import type { AssignMembers } from './_use-assign-members';

/** What the server takes per list page and per save (`BulkGuidIdsValidator`). */
const LIMIT = 100;

/** One message per failure: the server's own cause when it gives one, a plain
 * sentence for a deleted role; otherwise the panel's sentence alone. */
const reportSaveFailure = async (error: unknown, roleGone: string) => {
	const failure = toApiFailure(error);
	if (failure.kind === 'problem' && failure.status === 404) {
		toastLocalMutationResult.error(roleGone);
	} else if (failure.kind === 'problem' && failure.translationKey) {
		await displayLocalMutationFailure(error, '');
	}
};

type FindPeople = { roleId: string; query: string; canSeeHolders: boolean };

const findPeople = async (
	queryClient: QueryClient,
	{ roleId, query, canSeeHolders }: FindPeople,
): Promise<AddPanelSearchResult> => {
	const list = await queryClient.query(
		staffUsersApi.list.getFetchOptions({
			q: query,
			size: LIMIT,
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
		items: rows.map((row) => toPersonItem(row, holders.has(row.id))),
		total: list.totalCount ?? rows.length,
	};
};

export type AssignMembersDrawerProps = {
	roleId: string;
	roleName: string;
	assign: AssignMembers;
	onSessionExpired: () => void;
};

/** The staff role's « add members » panel: holders greyed, one bulk call per `LIMIT`. */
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

	const reasons = new Map([
		['already_assigned', t('staff-role-add-refused-already-assigned')],
		['not_found', t('staff-role-add-refused-not-found')],
		['max_roles_exceeded', t('staff-role-add-refused-max-roles-exceeded')],
	]);

	const search = (query: string) =>
		findPeople(queryClient, { roleId, query, canSeeHolders });

	const save = async (batch: AddPanelItem[]): Promise<AddPanelResult> => {
		try {
			const result = await assignUsers.mutateAsync({
				roleId,
				userIds: batch.map((item) => item.id),
			});
			return {
				refused: (result?.failedItems ?? []).map((failed) => ({
					id: String(failed.userId ?? ''),
					reason: reasons.get(failed.reason ?? '') ?? failed.reason ?? '',
				})),
			};
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
			} else {
				await reportSaveFailure(error, t('add-people-role-gone'));
			}
			throw error;
		}
	};

	if (!flow.canAssign) {
		return null;
	}

	return (
		<>
			<AddPeoplePanel
				roleName={roleName}
				open={flow.isOpen}
				onOpenChange={flow.setOpen}
				search={search}
				limit={LIMIT}
				onSave={save}
				onSaved={(added) => {
					if (added > 0 && added === flow.choices) {
						toastLocalMutationResult.success(
							t('staff-role-add-success', { count: added, role: roleName }),
						);
					}
				}}
				onChoicesChange={flow.setChoices}
			/>
			<ConfirmDialog
				tone="danger"
				title={t('add-people-leave-title')}
				description={t('add-people-leave-description', {
					count: flow.choices,
				})}
				cancelLabel={t('add-people-stay')}
				confirmLabel={t('add-people-leave')}
				isOpen={flow.dialogs.isNavigationBlocked}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						flow.dialogs.onStayOnPage();
					}
				}}
				onConfirm={flow.dialogs.onLeavePage}
			/>
		</>
	);
};
