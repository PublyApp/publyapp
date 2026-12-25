import { router } from 'react-query-kit';

import type {
	FindTopOrganisationsForStaffResponse,
	GetDashboardSeriesForStaffResponse,
} from '@org/client-ts/models/index';

import { staff } from './kit';

/** The series the staff dashboard endpoint serves (#2348, #2354, #2349, #2355). */
type StaffDashboardMetric =
	| 'audit_events'
	| 'sign_ins'
	| 'failed_sign_ins'
	| 'active_tenants'
	| 'members'
	| 'pending_invitations';

export type StaffDashboardSeriesVariables = {
	metric: StaffDashboardMetric;
	startDate: string;
	endDate: string;
	/** Viewer's IANA zone: the days are their local days. */
	timeZone: string;
};

export type StaffDashboardTopOrganisationsVariables = {
	startDate: string;
	endDate: string;
	/** Viewer's IANA zone: the days are their local days. */
	timeZone: string;
	size?: number;
};

/**
 * The `staff-dashboard` family (#2766): the metric series (overview sparklines,
 * growth, report charts and the heatmap) and the top-organisations ranking.
 * Both read through the staff session's client; the loader preloads the same
 * declarations the pages observe.
 */
export const staffDashboardApi = router(['staff', 'staff-dashboard'], {
	series: staff.query<
		GetDashboardSeriesForStaffResponse,
		StaffDashboardSeriesVariables
	>({
		resource: 'staff dashboard series',
		fetch: (client, variables) =>
			client.staff.dashboard.series.get({
				queryParameters: {
					metric: variables.metric,
					startDate: variables.startDate,
					endDate: variables.endDate,
					timeZone: variables.timeZone,
				},
			}),
	}),
	topOrganisations: staff.query<
		FindTopOrganisationsForStaffResponse,
		StaffDashboardTopOrganisationsVariables
	>({
		resource: 'staff dashboard top organisations',
		fetch: (client, variables) =>
			client.staff.dashboard.topOrganisations.get({
				queryParameters: {
					startDate: variables.startDate,
					endDate: variables.endDate,
					timeZone: variables.timeZone,
					size:
						variables.size === undefined ? undefined : String(variables.size),
				},
			}),
	}),
});

export const useStaffDashboardSeriesQuery = (
	variables: StaffDashboardSeriesVariables,
) => staffDashboardApi.series.useQuery({ variables });

export const useStaffDashboardTopOrganisationsQuery = (
	variables: StaffDashboardTopOrganisationsVariables,
) => staffDashboardApi.topOrganisations.useQuery({ variables });
