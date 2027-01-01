import { IconDownload, IconUserMinus } from '@tabler/icons-react';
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
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	STAFF_TENANT_MEMBER_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import {
	toStaffTenantUserBulkActionSummary,
	useBulkRemoveStaffTenantUsersMutation,
	useExportStaffTenantUsersMutation,
	type StaffTenantUserRow,
} from '~/lib/query/staff-tenant-users';
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';
import { downloadFile, formatExportDateStamp } from '~/utils/download-file';

import { BULK_ACTION_MAX_COUNT } from '@org/shared-ts/lib/constants';
import { resolveSupportedLanguage } from '@org/shared-ts/lib/i18n/shared';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** « Export the selected members » as a CSV: a message for every outcome. */
const useExportSelected = ({
	tenantId,
	tenantCode,
	selectedIds,
	isOverLimit,
	onSessionExpired,
}: {
	tenantId: string;
	tenantCode: string | null;
	selectedIds: string[];
	isOverLimit: boolean;
	onSessionExpired: () => void;
}) => {
	const { t, i18n } = useTranslation('common');
	const exportMutation = useExportStaffTenantUsersMutation();

	const performExport = async () => {
		if (selectedIds.length === 0 || isOverLimit) {
			toastLocalMutationResult.error(t('export-failed'));
			return;
		}

		let data: ArrayBuffer | undefined;
		try {
			data = await exportMutation.mutateAsync({
				tenantId,
				ids: selectedIds,
				language: resolveSupportedLanguage(i18n.language),
			});
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
				return;
			}

			await displayLocalMutationFailure(error, t('export-failed'));
			return;
		}

		if (!data) {
			toastLocalMutationResult.error(t('export-failed'));
			return;
		}

		try {
			downloadFile({
				data,
				fileName: `${tenantCode ?? tenantId}-members-${formatExportDateStamp(new Date())}.csv`,
				mimeType: 'text/csv',
			});
		} catch {
			toastLocalMutationResult.error(t('export-failed'));
			return;
		}

		toastLocalMutationResult.success(t('export-completed-success'));
	};

	return { performExport, isPending: exportMutation.isPending };
};

const toastBulkRemoveOutcome = (
	summary: { succeededCount: number; failedCount: number },
	t: (key: string, options?: Record<string, unknown>) => string,
) => {
	if (summary.failedCount === 0) {
		toastLocalMutationResult.success(
			t('tenant-user-bulk-remove-success', {
				count: summary.succeededCount,
			}),
			t('bulk-action-rows-may-leave-filter'),
		);
		return;
	}

	toastLocalMutationResult.error(
		summary.succeededCount === 0
			? t('tenant-user-bulk-remove-failure')
			: t('tenant-user-bulk-remove-partial-success', {
					succeeded: summary.succeededCount,
					failed: summary.failedCount,
				}),
		// Only hint that rows may leave the filtered view when at least
		// one row actually changed state. On a total failure
		// (succeededCount === 0) nothing left the view, so the hint
		// would contradict the leading count message.
		summary.succeededCount > 0
			? t('bulk-action-rows-may-leave-filter')
			: undefined,
	);
};

/** The bar's entries: the export for everyone, the removal for who may remove. */
const toMenuItems = (
	t: (key: string) => string,
	mayRemove: boolean,
	isActionPending: boolean,
): readonly BulkActionMenuItem[] => {
	const exportItem = {
		key: 'export',
		label: t('export-selected-users'),
		icon: <IconDownload />,
	};
	if (!mayRemove) {
		return [exportItem];
	}

	return [
		exportItem,
		{
			key: 'remove',
			label: t('remove-selected-from-tenant'),
			icon: <IconUserMinus />,
			variant: 'destructive',
			disabled: isActionPending,
		},
	];
};

export const TenantUserBulkActions = ({
	tenantId,
	tenantCode,
	rows,
	selection,
	onSessionExpired,
}: {
	tenantId: string;
	tenantCode: string | null;
	rows: StaffTenantUserRow[];
	selection: UseRowSelectionResult;
	onSessionExpired: () => void;
}) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const [isRemoveDialogOpen, setIsRemoveDialogOpen] = useState(false);
	const bulkRemoveMutation = useBulkRemoveStaffTenantUsersMutation();
	const rights = useStaffRights();
	const selectedRows = rows.filter((row) => selection.rowSelection[row.id]);
	const selectedIds = selectedRows.map((row) => row.id);
	// Only the members the API says the viewer may remove are sent.
	const removableIds = selectedRows.flatMap((row) =>
		rights.can(STAFF_TENANT_MEMBER_PERMISSION.remove, row) ? [row.id] : [],
	);
	const selectedCount = selection.selectedCount;
	const isOverLimit = selectedCount > BULK_ACTION_MAX_COUNT;
	const exporting = useExportSelected({
		tenantId,
		tenantCode,
		selectedIds,
		isOverLimit,
		onSessionExpired,
	});
	const isActionPending = bulkRemoveMutation.isPending || exporting.isPending;

	const performBulkRemove = async () => {
		if (removableIds.length === 0 || isOverLimit) {
			toastLocalMutationResult.error(t('tenant-user-bulk-remove-failure'));
			return;
		}

		let result;
		try {
			result = await bulkRemoveMutation.mutateAsync({
				tenantId,
				userIds: removableIds,
			});
		} catch (error) {
			setIsRemoveDialogOpen(false);
			if (shouldLogoutForFailure(error)) {
				onSessionExpired();
				return;
			}

			void invalidateAllStaffTenantScopes(queryClient);
			await displayLocalMutationFailure(
				error,
				t('tenant-user-bulk-remove-failure'),
			);
			return;
		}

		setIsRemoveDialogOpen(false);
		selection.clearSelection();
		toastBulkRemoveOutcome(toStaffTenantUserBulkActionSummary(result), t);
		void invalidateAllStaffTenantScopes(queryClient);
	};

	const onMenuItemClick = (key: string) => {
		if (key === 'export') {
			void exporting.performExport();
			return;
		}
		if (removableIds.length === 0) {
			toastLocalMutationResult.warning(t('bulk-no-access-nobody'));
			return;
		}
		setIsRemoveDialogOpen(true);
	};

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
					items={toMenuItems(
						t,
						rights.can(STAFF_TENANT_MEMBER_PERMISSION.remove),
						isActionPending,
					)}
					onMenuItemClick={onMenuItemClick}
				/>
			</DropdownMenu>

			<ConfirmDialog
				isOpen={isRemoveDialogOpen}
				title={t('remove-selected-from-tenant')}
				description={withSkippedNote(
					t('confirm-bulk-remove-tenant-users', {
						count: removableIds.length,
					}),
					selectedIds.length - removableIds.length,
					'bulk-skipped-member-no-access',
					t,
				)}
				confirmLabel={t('remove')}
				isPending={bulkRemoveMutation.isPending}
				onConfirm={() => {
					void performBulkRemove();
				}}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						setIsRemoveDialogOpen(false);
					}
				}}
			/>
		</>
	);
};
