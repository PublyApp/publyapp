import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateGlobalTenantUsers,
	toGlobalTenantUserBulkUnlinkSummary,
	useBulkUnlinkGlobalTenantUserCompaniesMutation,
} from '~/lib/query/staff-global-tenant-users';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** Single owner of the unlink flow (row menu and bulk bar share it, so they
 * cannot drift): mutate, read the per-item result, refresh, toast. A refused
 * item (last admin, stale row) is an error toast, never a success. The caller closes its dialog via onAnswered. */
export const useUnlinkTenantUserCompanies = (
	userId: string,
	scope: 'row' | 'bulk',
) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const mutation = useBulkUnlinkGlobalTenantUserCompaniesMutation();
	const [shouldLogout, setShouldLogout] = useState(false);

	// onAnswered fires as soon as the API has answered (or the call failed),
	// BEFORE the list refetch, so callers close the dialog and a second click
	// cannot resubmit while the refresh is still running.
	const unlink = async (
		tenantIds: string[],
		onAnswered: (isAnswered: boolean) => void,
	): Promise<void> => {
		const isRow = scope === 'row';
		let result;
		try {
			result = await mutation.mutateAsync({ userId, tenantIds });
		} catch (error) {
			onAnswered(false);
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return;
			}
			await displayLocalMutationFailure(
				error,
				t('tenant-user-company-bulk-remove-failure'),
			);
			return;
		}
		onAnswered(true);
		const summary = toGlobalTenantUserBulkUnlinkSummary(result);
		const hint = isRow ? undefined : t('bulk-action-rows-may-leave-filter');
		if (summary.failedCount === 0) {
			toastLocalMutationResult.success(
				t('tenant-user-company-bulk-remove-success', {
					count: summary.succeededCount,
				}),
				hint,
			);
		} else {
			// A single refused row says why (last admin, ...); the leave-filter
			// hint only makes sense if a row really changed.
			const reason = isRow ? summary.failedItems[0]?.error : undefined;
			toastLocalMutationResult.error(
				t('tenant-user-company-bulk-remove-partial-success', {
					succeeded: summary.succeededCount,
					failed: summary.failedCount,
				}),
				reason ?? (summary.succeededCount > 0 ? hint : undefined),
			);
		}
		await invalidateGlobalTenantUsers(queryClient);
	};

	return { unlink, isPending: mutation.isPending, shouldLogout };
};
