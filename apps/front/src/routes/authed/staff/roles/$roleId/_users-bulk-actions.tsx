import { IconChevronDown, IconUserMinus } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FLOATING_SELECTION_BAR_ACTION_BUTTON_CLASS_NAME } from '~/components/table/floating-selection-bar';
import type { UseRowSelectionResult } from '~/components/table/use-row-selection';
import { Button } from '~/components/ui/button';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { withSkippedNote } from '~/lib/bulk-skipped-note';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	type StaffRoleUserRow,
	useBulkUnassignStaffRoleUsersMutation,
} from '~/lib/query/staff-role-users';
import { invalidateStaffRoles } from '~/lib/query/staff-roles';

import { BULK_ACTION_MAX_COUNT } from '@org/shared-ts/lib/constants';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';
import { getUserDisplayName } from '@org/shared-ts/utils/user.utils';

/** Route-local bulk management action for the staff role "users" tab
 * (#1388): selection mode existed nowhere on this surface even though the API
 * ships `POST /staff/roles/{roleId}/users/unassign`. Mirrors
 * `StaffUsersListBulkActions` (`staff-users/_list-bulk-actions.tsx`) and follows
 * docs/guides/bulk-action-ux-conventions.md: the menu item renders
 * unconditionally; the click handler enforces eligibility and surfaces the
 * reason instead of hiding or disabling the item. */

type PendingAction = 'unassign' | null;

// Wire reasons (apps/api … BulkStaffRoleUserUnassignFailureReasons) →
// translated copy. Wire reasons arrive from the API as plain strings and an
// unknown future reason falls back to its raw value (transparent-failure
// principle), so lookup goes through Map.get instead of widening the literal
// to an open dictionary (no-known-value-widening).

type FailedItem = { userId?: string | null; reason?: string | null };

// One line per skipped row: the user's name, then the reason in plain words (an unknown
// reason keeps its raw value). Names resolve from the loaded rows.
const buildFailureLines = (
	items: FailedItem[],
	rows: StaffRoleUserRow[],
	t: (key: string) => string,
): string[] => {
	const reasonLabels = new Map<string, string>([
		['not_assigned', t('bulk-unassign-failed-item-not-assigned')],
		['not_found', t('bulk-unassign-failed-item-not-found')],
		['refused', t('bulk-unassign-failed-item-refused')],
		['last_full_access', t('bulk-unassign-failed-item-last-full-access')],
	]);
	return items.map((item) => {
		const userId = String(item.userId ?? '');
		const row = rows.find((candidate) => candidate.id === userId);
		const name = getUserDisplayName(
			{
				firstName: row?.firstName,
				lastName: row?.lastName,
				email: row?.email,
			},
			userId,
		);
		const reason = reasonLabels.get(item.reason ?? '') ?? item.reason ?? '';
		return [name, reason].filter(Boolean).join(': ');
	});
};

type UnassignResult =
	| {
			succeededCount?: number | null;
			failedCount?: number | null;
			failedItems?: FailedItem[] | null;
	  }
	| undefined;

// Plain success, or the error toast with the counts and each skipped row's cause.
const toastUnassignResult = (
	result: UnassignResult,
	rows: StaffRoleUserRow[],
	t: (key: string, options?: Record<string, unknown>) => string,
): void => {
	const succeededCount = result?.succeededCount ?? 0;
	const failedCount = result?.failedCount ?? 0;

	if (failedCount > 0) {
		// Transparent failure causes (owner product rule): every skipped row
		// gets its reason in plain words beside the counts, so "1 failed"
		// never strands the user without the next action. Names resolve from
		// the loaded rows; an unknown id falls back to its raw value.
		const failureLines = buildFailureLines(result?.failedItems ?? [], rows, t);

		// `publy`/oxlint interdit les ternaires imbriques : on calcule
		// l'avertissement de filtre en amont, la description reste identique.
		const filterWarning =
			succeededCount > 0 ? t('bulk-action-rows-may-leave-filter') : undefined;
		toastLocalMutationResult.error(
			t('staff-role-user-bulk-unassign-partial-success', {
				succeeded: succeededCount,
				failed: failedCount,
			}),
			failureLines.length > 0 ? failureLines.join('\n') : filterWarning,
		);
	} else {
		toastLocalMutationResult.success(
			t('staff-role-user-bulk-unassign-success', {
				count: succeededCount,
			}),
			t('bulk-action-rows-may-leave-filter'),
		);
	}
};

export const RoleUsersListBulkActions = ({
	roleId,
	rows,
	selection,
	onSessionExpired,
}: {
	roleId: string;
	rows: StaffRoleUserRow[];
	selection: UseRowSelectionResult;
	onSessionExpired: () => void;
}) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const [pendingAction, setPendingAction] = useState<PendingAction>(null);
	const unassignMutation = useBulkUnassignStaffRoleUsersMutation();

	const selectedUsers = rows.filter((row) => selection.rowSelection[row.id]);
	// Only the people the API says the viewer may take the role from are sent.
	const changeableUsers = selectedUsers.filter((user) => user.canBeChanged);
	const selectedCount = selection.selectedCount;
	const isOverLimit = selectedCount > BULK_ACTION_MAX_COUNT;
	const isActionPending = unassignMutation.isPending;

	// MenuItem renders unconditionally (docs/guides/bulk-action-ux-conventions.md):
	// the click handler enforces eligibility and surfaces the reason rather than
	// disabling or hiding the item.
	const handleMenuItemClick = (): void => {
		if (selectedCount === 0) {
			toastLocalMutationResult.warning(t('bulk-unassign-no-eligible-users'));
			return;
		}
		if (changeableUsers.length === 0) {
			toastLocalMutationResult.warning(t('bulk-no-access-nobody'));
			return;
		}
		setPendingAction('unassign');
	};

	const performUnassign = async () => {
		let result;
		try {
			// Only mutateAsync sits inside the try (mutation-feedback ownership:
			// the split try/catch keeps post-success bookkeeping out of the error
			// path).
			result = await unassignMutation.mutateAsync({
				roleId,
				userIds: changeableUsers.map((user) => user.id),
			});
		} catch (error) {
			setPendingAction(null);
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
				return;
			}

			await displayLocalMutationFailure(
				error,
				t('staff-role-user-bulk-unassign-failure'),
			);
			return;
		}

		setPendingAction(null);
		// Shared post-success bookkeeping (#1407-class contract): BOTH outcomes —
		// full success AND partial success — must clear the selection and
		// invalidate the role query family. These calls deliberately sit
		// outside the if/else below; moving them into the success-only branch is
		// killed by users-bulk-unassign.test.tsx's partial-success test.
		selection.clearSelection();

		toastUnassignResult(result, rows, t);

		await invalidateStaffRoles(queryClient);
	};

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={isOverLimit}
							title={
								isOverLimit
									? t('bulk-action-max-count-exceeded', {
											max: BULK_ACTION_MAX_COUNT,
											count: selectedCount,
										})
									: t('more-actions')
							}
							aria-label={t('more-actions')}
							className={FLOATING_SELECTION_BAR_ACTION_BUTTON_CLASS_NAME}
						/>
					}
				>
					{t('bulk-actions')}
					<IconChevronDown aria-hidden="true" className="size-3" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" side="top" sideOffset={6}>
					<DropdownMenuItem
						variant="destructive"
						disabled={isActionPending}
						onClick={handleMenuItemClick}
					>
						<IconUserMinus />
						{t('bulk-unassign')}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>

			<ConfirmDialog
				isOpen={pendingAction !== null}
				title={t('bulk-unassign')}
				description={withSkippedNote(
					t('bulk-unassign-staff-role-users-confirm', {
						count: changeableUsers.length,
					}),
					selectedUsers.length - changeableUsers.length,
					'bulk-skipped-person-no-access',
					t,
				)}
				confirmLabel={t('unassign')}
				isPending={isActionPending}
				onConfirm={() => {
					void performUnassign();
				}}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						setPendingAction(null);
					}
				}}
			/>
		</>
	);
};
