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
	useLinkGlobalTenantUserCompaniesMutation,
} from '~/lib/query/staff-global-tenant-users';
import { invalidateAllStaffTenantScopes } from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** Links the selected companies to the user, then toasts the outcome. */
export const useLinkCompaniesSubmit = ({
	userId,
	selectedTenantIds,
	close,
}: {
	userId: string;
	selectedTenantIds: ReadonlySet<string>;
	close: () => void;
}) => {
	const { t, i18n } = useTranslation('common');
	const queryClient = useQueryClient();
	const link = useLinkGlobalTenantUserCompaniesMutation();
	const [shouldLogout, setShouldLogout] = useState(false);

	const submit = async () => {
		if (selectedTenantIds.size === 0) {
			return;
		}

		try {
			const result = await link.mutateAsync({
				userId,
				tenantIds: [...selectedTenantIds],
			});
			close();

			const summary = toGlobalTenantUserBulkUnlinkSummary({
				succeededCount: result?.succeededCount ?? 0,
				failedCount: result?.failedCount ?? 0,
				failedItems: result?.failedItems ?? [],
			});

			await Promise.all([
				invalidateGlobalTenantUsers(queryClient),
				invalidateAllStaffTenantScopes(queryClient),
			]);

			if (summary.failedCount === 0) {
				toastLocalMutationResult.success(
					t('tenant-user-company-assign-success', {
						count: summary.succeededCount,
					}),
				);
				return;
			}

			// A list, one line per refused organisation: its name and its own reason.
			const reasons = summary.failedItems
				.filter((item) => item.translationKey !== null)
				.map(
					(item) =>
						`${item.tenantName ?? item.tenantId ?? ''}: ${i18n.t(
							item.translationKey ?? '',
							{ ns: 'response-message', count: item.limit ?? undefined },
						)}`,
				);
			toastLocalMutationResult.error(
				t('tenant-user-company-assign-partial-success', {
					succeeded: summary.succeededCount,
					failed: summary.failedCount,
				}),
				reasons.length > 0 ? reasons.join('\n') : undefined,
			);
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldLogout(true);
				return;
			}
			await displayLocalMutationFailure(
				error,
				t('tenant-user-company-assign-failure'),
			);
		}
	};

	return { submit, isPending: link.isPending, shouldLogout };
};
