import { ErrorKindState } from '~/components/error-views/error-kind-state';
import { LoadingSpinner } from '~/components/ui/loading-spinner';

import type { StaffRightsState } from './use-staff-rights';

/** While the rights are not known: a spinner, or, when the request failed, the error with a retry. */
export const StaffRightsPending = ({
	rights,
}: {
	rights: Pick<StaffRightsState, 'isFailed' | 'error' | 'retry'>;
}) => {
	if (rights.isFailed) {
		return (
			<ErrorKindState
				scale="inline"
				panel
				error={rights.error}
				onRetry={rights.retry}
				testId="staff-rights-error"
			/>
		);
	}

	return (
		<div
			className="flex justify-center py-12"
			data-testid="staff-rights-loading"
		>
			<LoadingSpinner />
		</div>
	);
};
