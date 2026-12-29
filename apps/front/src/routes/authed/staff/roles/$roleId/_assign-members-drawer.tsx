import type {
	AddPanelItem,
	AddPanelResult,
	AddPanelSearchResult,
} from '@radandevist/radan-ui/add-panel';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AddPeoplePanel } from '~/components/add-panel/add-people-panel';
import { toPersonItems } from '~/components/add-panel/person-item';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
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

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { useCanSeeStaffRoleHolders } from './_assign-permission';
import type { AssignMembers } from './_use-assign-members';

/** What the server takes per list page and per save (`BulkGuidIdsValidator`). */
const LIMIT = 100;

export type AssignMembersDrawerProps = {
	roleId: string;
	roleName: string;
	assign: AssignMembers;
	onSessionExpired: () => void;
};

/** The staff role's « add members » panel: the staff users the server finds,
 * the ones who already hold the role greyed, and one bulk call per `LIMIT`. */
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

	// The cache is read through `query`: a save invalidates both queries,
	// so the search the panel runs after it is a fresh one.
	const search = async (query: string): Promise<AddPanelSearchResult> => {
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
			items: toPersonItems(rows, holders),
			total: list.totalCount ?? rows.length,
		};
	};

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
				// The server's own reason (403 full-access role, 404 deleted role…)
				// in the app's shared words, next to the panel's « nothing saved ».
				await displayLocalMutationFailure(
					error,
					t('add-people-save-failed-none'),
				);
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
					// A partial save says so in the panel itself: no toast over it.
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
				isOpen={flow.dialogs.isDiscardOpen}
				onOpenChange={flow.dialogs.onDiscardOpenChange}
				onConfirm={flow.dialogs.onDiscard}
			/>
			<UnsavedChangesDialogs {...flow.dialogs} isDiscardOpen={false} />
		</>
	);
};
