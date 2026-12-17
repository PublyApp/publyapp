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

/** Closing a session: one, or every other. Each outcome toasts; the list is re-read before the mutation settles. */
export const useSessionActions = (tenantId: string | null) => {
	const { t } = useTranslation(['account', 'common']);
	const refresh = useRefreshOwnSessions(tenantId);
	// `onSettled` is awaited by TanStack: the mutation (and so the dialog's
	// spinner) stays pending until the list is re-read, whatever the outcome.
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

	const settle = async (action: () => Promise<string>) => {
		try {
			toastLocalMutationResult.success(await action());
		} catch (error) {
			await showFailure(error);
		}
	};

	return {
		isPending: close.isPending || closeOthers.isPending,
		closeSession: (sessionId: string) =>
			tenantId === null
				? Promise.resolve()
				: settle(async () => {
						await close.mutateAsync({ tenantId, sessionId });
						return t('session-closed-success');
					}),
		closeOtherSessions: () =>
			tenantId === null
				? Promise.resolve()
				: settle(async () => {
						await closeOthers.mutateAsync({ tenantId });
						return t('other-sessions-closed-success');
					}),
	};
};
