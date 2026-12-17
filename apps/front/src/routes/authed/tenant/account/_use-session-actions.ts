import { useTranslation } from 'react-i18next';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import {
	tenantAccountSessionsApi,
	useRefreshOwnSessions,
} from '~/lib/query/tenant-account-sessions';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

/** Closing one session, or every other: toasts, and the list is re-read before the call settles. */
export const useSessionActions = (tenantId: string | null) => {
	const { t } = useTranslation(['account', 'common']);
	const refresh = useRefreshOwnSessions(tenantId);
	// TanStack awaits `onSettled`: the dialog stays busy until the list is re-read.
	const close = tenantAccountSessionsApi.close.useMutation({
		onSettled: refresh,
	});
	const closeOthers = tenantAccountSessionsApi.closeOthers.useMutation({
		onSettled: refresh,
	});

	const showFailure = async (error: unknown) => {
		const failure = toApiFailure(error);
		// Closed from another device meanwhile: nothing failed, the list was stale.
		if (failure.kind === 'problem' && failure.status === 404) {
			toastLocalMutationResult.info(t('session-already-closed'));
			return;
		}
		// 409 (current session) and 403 (impersonation) say their own cause.
		await displayLocalMutationFailure(error, t('common:an-error-occurred'));
	};

	const settle = async (
		call: (id: string) => Promise<unknown>,
		success: string,
	) => {
		if (tenantId === null) {
			return;
		}
		try {
			await call(tenantId);
			toastLocalMutationResult.success(success);
		} catch (error) {
			await showFailure(error);
		}
	};

	return {
		isPending: close.isPending || closeOthers.isPending,
		closeSession: (sessionId: string) =>
			settle(
				(id) => close.mutateAsync({ tenantId: id, sessionId }),
				t('session-closed-success'),
			),
		closeOtherSessions: () =>
			settle(
				(id) => closeOthers.mutateAsync({ tenantId: id }),
				t('other-sessions-closed-success'),
			),
	};
};
