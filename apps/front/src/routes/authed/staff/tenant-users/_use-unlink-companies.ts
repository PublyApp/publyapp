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
 * item (last admin, stale row) is an error toast, never a success. Resolves
 * true when the API answered, false when the call itself failed. */
export const useUnlinkTenantUserCompanies = (userId: string) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const mutation = useBulkUnlinkGlobalTenantUserCompaniesMutation();
	const [shouldLogout, setShouldLogout] = useState(false);

	const unlink = async (tenantIds: string[]): Promise<boolean> => {
		try {
			const result = await mutation.mutateAsync({ userId, tenantIds });
			const summary = toGlobalTenantUserBulkUnlinkSummary(result);
			await invalidateGlobalTenantUsers(queryClient);
			if (summary.failedCount === 0) {
				toastLocalMutationResult.success(
					t('tenant-user-company-bulk-remove-success', {
						count: summary.succeededCount,
					}),
					t('bulk-action-rows-may-leave-filter'),
				);
				return true;
			}
			// The leave-filter hint only makes sense if a row really changed.
			toastLocalMutationResult.error(
				t('tenant-user-company-bulk-remove-partial-success', {
					succeeded: summary.succeededCount,
					failed: summary.failedCount,
				}),
				summary.succeededCount > 0
					? t('bulk-action-rows-may-leave-filter')
					: undefined,
			);
			return true;
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return false;
			}
			await displayLocalMutationFailure(
				error,
				t('tenant-user-company-bulk-remove-failure'),
			);
			return false;
		}
	};

	return { unlink, isPending: mutation.isPending, shouldLogout };
};
