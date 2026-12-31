import { IconPlayerPause, IconRefresh, IconTrash } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UseRowSelectionResult } from '~/components/table/use-row-selection';
import {
	type BulkActionMenuItem,
	BulkActionsMenu,
	BulkActionsTrigger,
} from '~/components/ui/bulk-actions-trigger';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { DropdownMenu } from '~/components/ui/dropdown-menu';
import { withSkippedNote } from '~/lib/bulk-skipped-note';
import { lifecycleConfirmTone } from '~/lib/lifecycle-action-variant';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	STAFF_USER_PERMISSION,
	type StaffRights,
} from '~/lib/permissions/use-staff-rights';
import { toCurrentUser, useCurrentUserQuery } from '~/lib/query/auth';
import {
	invalidateStaffUsers,
	type BulkStaffUserActionInput,
	type StaffUserRow,
	useBulkDeleteStaffUsersMutation,
	useBulkReactivateStaffUsersMutation,
	useBulkSuspendStaffUsersMutation,
} from '~/lib/query/staff-users';

import type {
	BulkStaffUserActionResult,
	BulkStaffUserFailedItem,
} from '@org/client-ts/models/index';
import { BULK_ACTION_MAX_COUNT } from '@org/shared-ts/lib/constants';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** Route-local bulk management actions for the shared staff-users list
 * (#820): the selection toolbar used to offer only Export even though the API
 * already ships `POST /staff/users/bulk-suspend|bulk-reactivate|bulk-delete`.
 * Mirrors `TenantBulkActions` (`staff/tenants.tsx`) and follows
 * docs/guides/bulk-action-ux-conventions.md: menu items render unconditionally;
 * the click handler enforces eligibility and surfaces the reason instead of
 * hiding or disabling items. */

type Translate = (key: string, options?: Record<string, unknown>) => string;

type StaffUserPendingAction = 'suspend' | 'reactivate' | 'delete' | null;

type StaffUserActionKey = Exclude<StaffUserPendingAction, null>;

// Statuses arrive as raw backend strings ("Active"/"Suspended"); normalize
// lowercase-trim as the staff status module does (`~/lib/staff-user-status`).
const STAFF_USER_STATUS_ACTIVE = 'active';
const STAFF_USER_STATUS_SUSPENDED = 'suspended';

const STAFF_USER_BULK_FAILURE_KEYS = {
	suspend: 'staff-user-bulk-suspend-failure',
	reactivate: 'staff-user-bulk-reactivate-failure',
	delete: 'staff-user-bulk-delete-failure',
} satisfies Record<StaffUserActionKey, string>;

const STAFF_USER_BULK_SUCCESS_KEYS = {
	suspend: 'staff-user-bulk-suspend-success',
	reactivate: 'staff-user-bulk-reactivate-success',
	delete: 'staff-user-bulk-delete-success',
} satisfies Record<StaffUserActionKey, string>;

const STAFF_USER_BULK_PARTIAL_SUCCESS_KEYS = {
	suspend: 'staff-user-bulk-suspend-partial-success',
	reactivate: 'staff-user-bulk-reactivate-partial-success',
	delete: 'staff-user-bulk-delete-partial-success',
} satisfies Record<StaffUserActionKey, string>;

const ACTION_PERMISSIONS = {
	suspend: STAFF_USER_PERMISSION.suspend,
	reactivate: STAFF_USER_PERMISSION.reactivate,
	delete: STAFF_USER_PERMISSION.delete,
} satisfies Record<StaffUserActionKey, string>;

const INELIGIBLE_MESSAGE_KEYS = {
	suspend: 'bulk-suspend-disabled-no-active-users',
	reactivate: 'bulk-reactivate-disabled-no-suspended-users',
	delete: 'bulk-delete-disabled-until-all-suspended',
} satisfies Record<StaffUserActionKey, string>;

const getConfirmDialogConfig = (
	action: StaffUserPendingAction,
	count: number,
	t: Translate,
) => {
	switch (action) {
		case 'suspend':
			return {
				title: t('bulk-suspend'),
				description: t('bulk-suspend-staff-users-confirm', { count }),
				confirmLabel: t('suspend'),
			};
		case 'reactivate':
			return {
				title: t('bulk-reactivate'),
				description: t('bulk-reactivate-staff-users-confirm', { count }),
				confirmLabel: t('reactivate'),
			};
		case 'delete':
			return {
				title: t('bulk-delete'),
				description: t('bulk-delete-staff-users-confirm', { count }),
				confirmLabel: t('delete'),
			};
		default:
			return { title: '', description: '', confirmLabel: '' };
	}
};

const MAX_NAMES_PER_REASON = 3;

/** One line per reason, with the people it concerns. The API sends a response key. */
const describeFailures = (
	failedItems: readonly BulkStaffUserFailedItem[] | null | undefined,
	rows: readonly StaffUserRow[],
	t: Translate,
	language: string,
): string => {
	const nameById = new Map(rows.map((row) => [row.id, row.displayName]));
	const namesByReason = new Map<string, string[]>();
	for (const { userId, errorEscaped } of failedItems ?? []) {
		if (!errorEscaped) {
			continue;
		}
		const names = namesByReason.get(errorEscaped) ?? [];
		const name = nameById.get(String(userId));
		namesByReason.set(errorEscaped, name ? [...names, name] : names);
	}

	const list = new Intl.ListFormat(language);
	return [...namesByReason]
		.map(([key, names]) => {
			const reason = t(key, { ns: 'response-message' });
			if (names.length === 0) {
				return reason;
			}
			const shown = names.slice(0, MAX_NAMES_PER_REASON);
			const count = names.length - shown.length;
			if (count > 0) {
				shown.push(t('bulk-failure-others', { count }));
			}
			return t('bulk-failure-line', { names: list.format(shown), reason });
		})
		.join('\n');
};

/** The own account is never eligible for suspend; delete needs a suspended
 * account, which the signed-in person's never is. */
const findEligibleIds = (
	action: StaffUserActionKey,
	selectedUsers: readonly StaffUserRow[],
	ownUserId: string | undefined,
): string[] => {
	const idsWithStatus = (status: string) =>
		selectedUsers.flatMap((user) =>
			user.status?.trim().toLowerCase() === status ? [user.id] : [],
		);

	if (action === 'suspend') {
		return idsWithStatus(STAFF_USER_STATUS_ACTIVE).filter(
			(id) => id !== ownUserId,
		);
	}
	const suspendedIds = idsWithStatus(STAFF_USER_STATUS_SUSPENDED);
	return suspendedIds.length === selectedUsers.length ? suspendedIds : [];
};

const toastBulkOutcome = (
	action: StaffUserActionKey,
	result: BulkStaffUserActionResult | undefined,
	rows: readonly StaffUserRow[],
	t: Translate,
	language: string,
): void => {
	const succeededCount = result?.succeededCount ?? 0;
	const failedCount = result?.failedCount ?? 0;

	if (failedCount > 0) {
		// Only hint that rows may leave the filtered view when at least
		// one row actually changed state. On a total failure
		// (succeededCount === 0) nothing left the view, so the hint
		// would contradict the leading count message.
		const filterWarning =
			succeededCount > 0 ? t('bulk-action-rows-may-leave-filter') : undefined;
		toastLocalMutationResult.error(
			t(STAFF_USER_BULK_PARTIAL_SUCCESS_KEYS[action], {
				succeeded: succeededCount,
				failed: failedCount,
			}),
			describeFailures(result?.failedItems, rows, t, language) || filterWarning,
		);
	} else {
		toastLocalMutationResult.success(
			t(STAFF_USER_BULK_SUCCESS_KEYS[action], { count: succeededCount }),
			t('bulk-action-rows-may-leave-filter'),
		);
	}
};

const ineligibleMessage = (
	action: StaffUserActionKey,
	isOwnAccountSelected: boolean,
	selectedCount: number,
	t: Translate,
): string => {
	if (selectedCount === 0) {
		return t('bulk-no-access-nobody');
	}

	if (isOwnAccountSelected && action !== 'reactivate') {
		if (selectedCount === 1) {
			return t('bulk-own-account-only');
		}
		if (action === 'suspend') {
			return t('bulk-suspend-nobody-eligible');
		}
	}
	return t(INELIGIBLE_MESSAGE_KEYS[action]);
};

/** The confirmation sentence, with the items left out and why. */
const describeConfirmation = ({
	action,
	description,
	skipped,
	isOwnAccountLeftOut,
	t,
}: {
	action: StaffUserActionKey | null;
	description: string;
	skipped: number;
	isOwnAccountLeftOut: boolean;
	t: Translate;
}): string => {
	const note = withSkippedNote(
		description,
		skipped - (isOwnAccountLeftOut ? 1 : 0),
		action === 'suspend'
			? 'bulk-skipped-user-not-active'
			: 'bulk-skipped-user-not-suspended',
		t,
	);
	if (isOwnAccountLeftOut) {
		return `${note} ${t('bulk-own-account-left-out')}`;
	}
	return note;
};

/** The confirmation dialog: its title and sentence, with who is left out and why. */
const describeDialog = ({
	pendingAction,
	selectedCount,
	actionableCount,
	eligibleCount,
	isOwnAccountSelected,
	t,
}: {
	pendingAction: StaffUserPendingAction;
	selectedCount: number;
	/** Selected people the viewer's rights allow this action on. */
	actionableCount: number;
	eligibleCount: number;
	isOwnAccountSelected: boolean;
	t: Translate;
}) => {
	const dialogConfig = getConfirmDialogConfig(pendingAction, eligibleCount, t);
	const confirmDescription = describeConfirmation({
		action: pendingAction,
		description: withSkippedNote(
			dialogConfig.description,
			selectedCount - actionableCount,
			'bulk-skipped-user-no-access',
			t,
		),
		skipped: actionableCount - eligibleCount,
		isOwnAccountLeftOut: pendingAction === 'suspend' && isOwnAccountSelected,
		t,
	});
	return { dialogConfig, confirmDescription };
};

export const StaffUsersListBulkActions = ({
	rows,
	selection,
	onSessionExpired,
	rights,
}: {
	rows: StaffUserRow[];
	selection: UseRowSelectionResult;
	onSessionExpired: () => void;
	/** Read by the page, so the loader-warmed rights have an observer. */
	rights: StaffRights;
}) => {
	const { t, i18n } = useTranslation('common');
	const queryClient = useQueryClient();
	const [pendingAction, setPendingAction] =
		useState<StaffUserPendingAction>(null);
	const bulkSuspendMutation = useBulkSuspendStaffUsersMutation();
	const bulkReactivateMutation = useBulkReactivateStaffUsersMutation();
	const bulkDeleteMutation = useBulkDeleteStaffUsersMutation();

	// preload-exempt: session-stable current user (staleTime Infinity), already fetched by the shell
	const ownUserId = toCurrentUser(useCurrentUserQuery().data)?.id;
	// What the viewer's rights allow never reaches the menu or the request; the
	// API still judges the rest.
	const allowedActions = (
		Object.keys(ACTION_PERMISSIONS) as StaffUserActionKey[]
	).filter((action) => rights.can(ACTION_PERMISSIONS[action]));
	const selectedUsers = rows.filter((row) => selection.rowSelection[row.id]);
	const isOwnAccountSelected = selectedUsers.some(
		(user) => user.id === ownUserId,
	);
	const selectedCount = selection.selectedCount;
	const isOverLimit = selectedCount > BULK_ACTION_MAX_COUNT;
	const mutations = {
		suspend: bulkSuspendMutation,
		reactivate: bulkReactivateMutation,
		delete: bulkDeleteMutation,
	} satisfies Record<StaffUserActionKey, { isPending: boolean }>;
	const isActionPending = Object.values(mutations).some(
		(mutation) => mutation.isPending,
	);

	// The selected rows this action is allowed on, for this viewer.
	const actionableFor = (action: StaffUserActionKey) =>
		selectedUsers.filter((row) => rights.can(ACTION_PERMISSIONS[action], row));

	const eligibleIdsFor = (action: StaffUserActionKey) =>
		findEligibleIds(action, actionableFor(action), ownUserId);

	const ineligibleMessageFor = (action: StaffUserActionKey): string =>
		ineligibleMessage(
			action,
			isOwnAccountSelected,
			actionableFor(action).length,
			t,
		);

	// MenuItems render unconditionally (docs/guides/bulk-action-ux-conventions.md):
	// the click handler enforces eligibility and surfaces the reason rather than
	// disabling or hiding the item.
	const handleMenuItemClick = (action: StaffUserActionKey): void => {
		if (eligibleIdsFor(action).length === 0) {
			toastLocalMutationResult.warning(ineligibleMessageFor(action));
			return;
		}
		setPendingAction(action);
	};

	const performBulkAction = async (action: StaffUserActionKey) => {
		const args: BulkStaffUserActionInput = {
			userIds: eligibleIdsFor(action),
		};

		let result;
		try {
			// Only mutateAsync sits inside the try (mutation-feedback ownership:
			// the split try/catch keeps post-success bookkeeping out of the error
			// path).
			result = await mutations[action].mutateAsync(args);
		} catch (error) {
			setPendingAction(null);
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
				return;
			}

			await displayLocalMutationFailure(
				error,
				t(STAFF_USER_BULK_FAILURE_KEYS[action]),
			);
			return;
		}

		setPendingAction(null);
		selection.clearSelection();

		toastBulkOutcome(action, result, rows, t, i18n.language);

		await invalidateStaffUsers(queryClient);
	};

	const { dialogConfig, confirmDescription } = describeDialog({
		pendingAction,
		selectedCount: selectedUsers.length,
		actionableCount: pendingAction ? actionableFor(pendingAction).length : 0,
		eligibleCount: pendingAction ? eligibleIdsFor(pendingAction).length : 0,
		isOwnAccountSelected,
		t,
	});

	const allMenuItems: readonly BulkActionMenuItem<StaffUserActionKey>[] = [
		{ key: 'reactivate', label: t('bulk-reactivate'), icon: <IconRefresh /> },
		{
			key: 'suspend',
			label: t('bulk-suspend'),
			icon: <IconPlayerPause />,
			variant: 'destructive',
			disabled: isActionPending,
		},
		{
			key: 'delete',
			label: t('bulk-delete'),
			icon: <IconTrash />,
			variant: 'destructive',
			disabled: isActionPending,
		},
	];

	// Only what the viewer may ever do; no action at all, no menu.
	const menuItems = allMenuItems.filter((item) =>
		allowedActions.includes(item.key),
	);

	return (
		<>
			{menuItems.length === 0 ? null : (
				<DropdownMenu>
					<BulkActionsTrigger
						triggerLabel={t('bulk-actions')}
						isOverLimit={isOverLimit}
						overLimitMessage={t('bulk-action-max-count-exceeded', {
							max: BULK_ACTION_MAX_COUNT,
							count: selectedCount,
						})}
					/>
					<BulkActionsMenu
						items={menuItems}
						onMenuItemClick={handleMenuItemClick}
					/>
				</DropdownMenu>
			)}

			<ConfirmDialog
				isOpen={pendingAction !== null}
				title={dialogConfig.title}
				description={confirmDescription}
				confirmLabel={dialogConfig.confirmLabel}
				tone={lifecycleConfirmTone(pendingAction)}
				isPending={isActionPending}
				onConfirm={() => {
					if (pendingAction) {
						void performBulkAction(pendingAction);
					}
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
