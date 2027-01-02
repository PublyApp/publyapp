import { CancelScheduleDialog } from './_cancel-schedule-dialog';
import { useScheduleRequest } from './_schedule-request';

/** The actions on a scheduled post and the windows they open: what a page
 * gives its rows, and renders once. */
export const useScheduleActions = () => {
	const cancel = useScheduleRequest();
	return {
		handlers: { cancel: cancel.requestSchedule },
		windows: cancel.dialogProps.request ? (
			<CancelScheduleDialog {...cancel.dialogProps} />
		) : null,
	};
};
