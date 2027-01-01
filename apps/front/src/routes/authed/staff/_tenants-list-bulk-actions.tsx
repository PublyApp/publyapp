import {
	IconArchiveOff,
	IconPlayerPause,
	IconRefresh,
	IconTrash,
} from '@tabler/icons-react';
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
import { confirmToneForVariant } from '~/components/ui/confirm-tone';
import { DropdownMenu } from '~/components/ui/dropdown-menu';
import { bulkFailureReasons } from '~/lib/bulk-failure-reasons';
import { withSkippedNote } from '~/lib/bulk-skipped-note';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateStaffTenants,
	type StaffTenantRow,
	useBulkDeleteStaffTenantsMutation,
	useBulkReactivateStaffTenantsMutation,
	useBulkRestoreStaffTenantsMutation,
	useBulkSuspendStaffTenantsMutation,
} from '~/lib/query/staff-tenants';

import { BULK_ACTION_MAX_COUNT } from '@org/shared-ts/lib/constants';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { bulkEligibleIds } from './_tenants-list-bulk-eligibility';
import type { TenantListRights } from './_tenants-list-rights';
import type { PendingLifecycleAction } from './_tenants-list-row-actions';

type Translate = (key: string, options?: Record<string, unknown>) => string;

type TenantBulkActionKey = 'suspend' | 'reactivate' | 'delete' | 'restore';

const TENANT_BULK_FAILURE_KEYS = {
	suspend: 'tenant-bulk-suspend-failure',
	reactivate: 'tenant-bulk-reactivate-failure',
	delete: 'tenant-bulk-delete-failure',
	restore: 'tenant-bulk-restore-failure',
} satisfies Record<TenantBulkActionKey, string>;

/** Why a selected organisation is left out of each action. `delete` is
 * all-or-nothing, so its key is never shown with a count above zero. */
const TENANT_BULK_SKIPPED_KEYS = {
	suspend: 'bulk-skipped-tenant-not-active',
	reactivate: 'bulk-skipped-tenant-not-suspended',
	delete: 'bulk-skipped-tenant-not-suspended',
	restore: 'bulk-skipped-tenant-not-archived',
} satisfies Record<TenantBulkActionKey, string>;

/** The confirmation sentence, with the selected organisations left out and why. */
const describeConfirmation = (
	action: PendingLifecycleAction,
	description: string,
	skipped: number,
	t: Translate,
): string => {
	if (action === null) {
		return description;
	}
	return withSkippedNote(
		description,
		skipped,
		TENANT_BULK_SKIPPED_KEYS[action],
		t,
	);
};

const TENANT_BULK_SUCCESS_KEYS = {
	suspend: 'tenant-bulk-suspend-success',
	reactivate: 'tenant-bulk-reactivate-success',
	delete: 'tenant-bulk-delete-success',
	restore: 'tenant-bulk-restore-success',
} satisfies Record<TenantBulkActionKey, string>;

const TENANT_BULK_PARTIAL_SUCCESS_KEYS = {
	suspend: 'tenant-bulk-suspend-partial-success',
	reactivate: 'tenant-bulk-reactivate-partial-success',
	delete: 'tenant-bulk-delete-partial-success',
	restore: 'tenant-bulk-restore-partial-success',
} satisfies Record<TenantBulkActionKey, string>;

const getBulkConfirmDialogConfig = (
	action: PendingLifecycleAction,
	count: number,
	t: (key: string, options?: Record<string, unknown>) => string,
) => {
	switch (action) {
		case 'suspend':
			return {
				title: t('bulk-suspend'),
				description: t('bulk-suspend-confirm', { count }),
				confirmLabel: t('suspend'),
			};
		case 'reactivate':
			return {
				title: t('bulk-reactivate'),
				description: t('bulk-reactivate-confirm', { count }),
				confirmLabel: t('reactivate'),
			};
		case 'restore':
			return {
				title: t('bulk-restore'),
				description: t('bulk-restore-confirm', { count }),
				confirmLabel: t('restore'),
			};
		case 'delete':
			return {
				title: t('bulk-delete'),
				description: t('bulk-delete-confirm', { count }),
				confirmLabel: t('delete'),
			};
		default:
			return { title: '', description: '', confirmLabel: '' };
	}
};

/** Confirm tone rule (conventions guide): red only for a destructive action,
 * read from the menu item itself so there is one source. */
const confirmToneFor = (
	items: readonly BulkActionMenuItem<TenantBulkActionKey>[],
	action: PendingLifecycleAction,
): 'danger' | 'primary' => {
	const item = items.find((candidate) => candidate.key === action);
	return confirmToneForVariant(item?.variant);
};

type BulkResult =
	| {
			succeededCount?: number | null;
			failedCount?: number | null;
			failedItems?: Parameters<typeof bulkFailureReasons>[0] | null;
	  }
	| undefined;

/** The toast after a bulk call: all done, or what failed and why. */
const toastBulkOutcome = (
	action: TenantBulkActionKey,
	result: BulkResult,
	t: Translate,
	exists: (key: string, options?: Record<string, unknown>) => boolean,
) => {
	const succeededCount = result?.succeededCount ?? 0;
	const failedCount = result?.failedCount ?? 0;
	if (failedCount === 0) {
		toastLocalMutationResult.success(
			t(TENANT_BULK_SUCCESS_KEYS[action], { count: succeededCount }),
			t('bulk-action-rows-may-leave-filter'),
		);
		return;
	}

	const reasons = bulkFailureReasons(result?.failedItems ?? [], t, exists);
	const filterWarning =
		succeededCount > 0 ? t('bulk-action-rows-may-leave-filter') : undefined;
	const noReasonFallback =
		succeededCount === 0 && reasons.length === 0
			? t('bulk-action-total-failure-no-reason')
			: undefined;
	toastLocalMutationResult.error(
		t(TENANT_BULK_PARTIAL_SUCCESS_KEYS[action], {
			succeeded: succeededCount,
			failed: failedCount,
		}),
		reasons.length > 0
			? reasons.join('\n')
			: (filterWarning ?? noReasonFallback),
	);
};

/** Why a bulk action found nothing to do on the selection. */
const ineligibleMessageFor = (
	action: TenantBulkActionKey,
	t: Translate,
): string => {
	const keys = {
		restore: 'bulk-restore-disabled-no-archived-tenants',
		suspend: 'bulk-suspend-disabled-no-active-tenants',
		reactivate: 'bulk-reactivate-disabled-no-suspended-tenants',
		delete: 'bulk-delete-disabled-until-all-tenants-suspended',
	} satisfies Record<TenantBulkActionKey, string>;
	return t(keys[action]);
};

/** The four bulk mutations, by action, and whether one is running. */
const useBulkMutations = () => {
	const suspend = useBulkSuspendStaffTenantsMutation();
	const reactivate = useBulkReactivateStaffTenantsMutation();
	const remove = useBulkDeleteStaffTenantsMutation();
	const restore = useBulkRestoreStaffTenantsMutation();
	return {
		// One mutation per action: the lookup replaces an if/else chain (strategy).
		byAction: { suspend, reactivate, delete: remove, restore },
		isActionPending:
			suspend.isPending ||
			reactivate.isPending ||
			remove.isPending ||
			restore.isPending,
	} satisfies {
		byAction: Record<TenantBulkActionKey, { mutateAsync: unknown }>;
		isActionPending: boolean;
	};
};

/** The menu entries the viewer may use: an action never possible is not offered. */
const bulkMenuItems = (
	rights: TenantListRights,
	t: Translate,
	isActionPending: boolean,
): readonly BulkActionMenuItem<TenantBulkActionKey>[] => {
	const all: BulkActionMenuItem<TenantBulkActionKey>[] = [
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
		{
			key: 'restore',
			label: t('bulk-restore'),
			icon: <IconArchiveOff />,
			disabled: isActionPending,
		},
	];
	return all.filter((item) => rights[item.key]);
};

/**
 * The organisations list's bulk lifecycle actions. The entries the viewer may
 * use always render (docs/guides/bulk-action-ux-conventions.md): an ineligible
 * click shows the reason as a toast instead of disabling or hiding the item.
 */
export const TenantBulkActions = ({
	rows,
	selection,
	rights,
	onSessionExpired,
}: {
	rows: StaffTenantRow[];
	rights: TenantListRights;
	selection: UseRowSelectionResult;
	onSessionExpired: () => void;
}) => {
	const { t, i18n } = useTranslation('common');
	const queryClient = useQueryClient();
	const [pendingAction, setPendingAction] =
		useState<PendingLifecycleAction>(null);
	const { byAction, isActionPending } = useBulkMutations();

	const selectedTenants = rows.filter((row) => selection.rowSelection[row.id]);
	const selectedCount = selection.selectedCount;
	const isOverLimit = selectedCount > BULK_ACTION_MAX_COUNT;

	const eligibleIdsFor = (action: PendingLifecycleAction): string[] =>
		bulkEligibleIds(action, selectedTenants, rights);

	const handleMenuItemClick = (action: TenantBulkActionKey) => {
		if (eligibleIdsFor(action).length === 0) {
			toastLocalMutationResult.warning(ineligibleMessageFor(action, t));
			return;
		}
		setPendingAction(action);
	};

	const performBulkAction = async (action: TenantBulkActionKey) => {
		let result;
		try {
			result = await byAction[action].mutateAsync({
				tenantIds: eligibleIdsFor(action),
			});
		} catch (error) {
			setPendingAction(null);
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
				return;
			}

			await displayLocalMutationFailure(
				error,
				t(TENANT_BULK_FAILURE_KEYS[action]),
			);
			return;
		}

		setPendingAction(null);
		selection.clearSelection();
		toastBulkOutcome(action, result, t, (key, options) =>
			i18n.exists(key, options),
		);
		await invalidateStaffTenants(queryClient);
	};

	const eligibleCount = eligibleIdsFor(pendingAction).length;
	const dialogConfig = getBulkConfirmDialogConfig(
		pendingAction,
		eligibleCount,
		t,
	);
	const menuItems = bulkMenuItems(rights, t, isActionPending);

	return (
		<>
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

			<ConfirmDialog
				isOpen={pendingAction !== null}
				title={dialogConfig.title}
				description={describeConfirmation(
					pendingAction,
					dialogConfig.description,
					selectedTenants.length - eligibleCount,
					t,
				)}
				confirmLabel={dialogConfig.confirmLabel}
				isPending={isActionPending}
				tone={confirmToneFor(menuItems, pendingAction)}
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
