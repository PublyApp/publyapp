import { CancelScheduleDialog } from './_cancel-schedule-dialog';
import { MoveScheduleDrawer } from './_move-schedule-drawer';
import { useScheduleRequest } from './_schedule-request';

/** The two actions on a scheduled post and the windows they open: what a page
 * gives its rows, and renders once. */
export const useScheduleActions = () => {
	const cancel = useScheduleRequest();
	const move = useScheduleRequest();
	return {
		handlers: { cancel: cancel.requestSchedule, move: move.requestSchedule },
		windows: (
			<>
				{cancel.dialogProps.request ? (
					<CancelScheduleDialog {...cancel.dialogProps} />
				) : null}
				{/* Mounted on first use: each holds a list query, the drawer a router blocker. */}
				{move.dialogProps.request ? (
					<MoveScheduleDrawer
						key={move.dialogProps.request.opening}
						{...move.dialogProps}
					/>
				) : null}
			</>
		),
	};
};
