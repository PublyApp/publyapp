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
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

// The API only sends free text for a refused item (no code yet), so the
// known sentences are mapped to i18n keys; anything else shows no reason.
// Replace with stable API codes: #2759.
const REFUSAL_KEYS = new Map<string, string>([
	[
		'Cannot remove the last admin from the tenant',
		'tenant-user-remove-refused-last-admin',
	],
	['User not found in tenant', 'tenant-user-remove-refused-not-member'],
	['cannot-act-on-owner', 'tenant-user-remove-refused-owner'],
	['Failed to remove user from tenant', 'tenant-user-remove-refused-failed'],
]);

/** Translated reason, only when exactly one item was refused with a known text. */
const refusalReason = (
	items: { error: string | null }[],
	t: (key: string) => string,
): string | undefined => {
	const key =
		items.length === 1 ? REFUSAL_KEYS.get(items[0]?.error ?? '') : undefined;
	return key ? t(key) : undefined;
};

/** Single owner of the unlink flow (row menu and bulk bar share it, so they
 * cannot drift): mutate, read the per-item result, refresh, toast. A refused
 * item (last admin, stale row) is an error toast, never a success. The caller closes its dialog via onAnswered. */
export const useUnlinkTenantUserCompanies = (userId: string) => {
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const mutation = useBulkUnlinkGlobalTenantUserCompaniesMutation();
	const [shouldLogout, setShouldLogout] = useState(false);

	// Read again, never waited for: a message is never delayed by a refresh.
	const refresh = () =>
		Promise.all([
			invalidateGlobalTenantUsers(queryClient),
			invalidateAllStaffTenantScopes(queryClient),
		]);

	// onAnswered fires as soon as the API has answered (or the call failed),
	// BEFORE the list refetch, so callers close the dialog and a second click
	// cannot resubmit while the refresh is still running.
	const unlink = async (
		tenantIds: string[],
		onAnswered: (isAnswered: boolean) => void,
	): Promise<void> => {
		let result;
		try {
			result = await mutation.mutateAsync({ userId, tenantIds });
		} catch (error) {
			onAnswered(false);
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return;
			}
			void refresh();
			await displayLocalMutationFailure(
				error,
				t('tenant-user-company-bulk-remove-failure'),
			);
			return;
		}
		onAnswered(true);
		const summary = toGlobalTenantUserBulkUnlinkSummary(result);
		const hint =
			tenantIds.length > 1 ? t('bulk-action-rows-may-leave-filter') : undefined;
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
			const reason = refusalReason(summary.failedItems, t);
			toastLocalMutationResult.error(
				t('tenant-user-company-bulk-remove-partial-success', {
					succeeded: summary.succeededCount,
					failed: summary.failedCount,
				}),
				reason ?? (summary.succeededCount > 0 ? hint : undefined),
			);
		}
		void refresh();
	};

	return { unlink, isPending: mutation.isPending, shouldLogout };
};
