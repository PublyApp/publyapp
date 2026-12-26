import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import {
	invalidateStaffJobsQueries,
	useStaffRequeueDeadLetterMutation,
	type StaffDeadLetterRow,
} from '~/lib/query/staff-jobs';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import type { StaffJobPermissions } from './_permissions';

/** The requeue dialog's state and its confirm flow: one hook so the page
 * only wires it (target row, note, inline error, session-expiry logout). */
export const useDeadLetterRequeue = ({
	permissions,
	t,
}: {
	permissions: StaffJobPermissions;
	t: (key: string) => string;
}) => {
	const queryClient = useQueryClient();
	const mutation = useStaffRequeueDeadLetterMutation();
	const [shouldLogout, setShouldLogout] = useState(false);
	const [target, setTarget] = useState<StaffDeadLetterRow | null>(null);
	const [note, setNote] = useState('');
	const [error, setError] = useState<string | null>(null);

	const close = (): void => {
		setTarget(null);
		setNote('');
		setError(null);
	};

	const confirm = async (): Promise<void> => {
		// An in-flight permission request (or a failed one) leaves the real
		// grant unknown: a click must not silently vanish.
		if (!target || !permissions.canRequeue) {
			close();
			return;
		}

		try {
			await mutation.mutateAsync({ deadLetterId: target.id, note });
		} catch (failure) {
			setError(
				getLocalizedFailureMessage(toApiFailure(failure), {
					fallback: t('common:an-error-occurred'),
				}),
			);
			if (shouldLogoutForFailure(failure)) {
				close();
				setShouldLogout(true);
			}
			return;
		}

		void invalidateStaffJobsQueries(queryClient);
		close();
	};

	return {
		target,
		note,
		error,
		shouldLogout,
		isPending: mutation.isPending,
		setTarget,
		setNote,
		confirm,
		onOpenChange: (open: boolean): void => {
			if (!open) {
				close();
			}
		},
	};
};
