import { Tabs } from '@radandevist/radan-ui/tabs';
import { Link, Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import {
	StaffUserOverviewContext,
	type StaffUserOverviewContextValue,
} from './staff-users/$userId/_overview-context';

type StaffUserSection = 'overview' | 'permissions' | 'activity' | 'settings';

export type { StaffUserSection };

/** The section tab strip plus the routed outlet wrapped in the overview
 * context provider. Extracted from the route component so it stays
 * reviewable in isolation. */
export const StaffUserSectionTabs = ({
	userId,
	activeSection,
	contextValue,
}: {
	userId: string;
	activeSection: StaffUserSection;
	contextValue: StaffUserOverviewContextValue;
}) => {
	const { t } = useTranslation(['staff-users', 'common']);

	return (
		<Tabs value={activeSection}>
			<Tabs.List variant="underline">
				<Tabs.Tab
					value="overview"
					render={<Link to="/staff/staff-users/$userId" params={{ userId }} />}
				>
					{t('common:overview')}
				</Tabs.Tab>
				<Tabs.Tab
					value="permissions"
					render={
						<Link
							to="/staff/staff-users/$userId/permissions"
							params={{ userId }}
						/>
					}
				>
					{t('common:permissions')}
				</Tabs.Tab>
				<Tabs.Tab
					value="activity"
					render={
						<Link
							to="/staff/staff-users/$userId/activity"
							params={{ userId }}
						/>
					}
				>
					{t('common:activity')}
				</Tabs.Tab>
				<Tabs.Tab
					value="settings"
					render={
						<Link
							to="/staff/staff-users/$userId/settings"
							params={{ userId }}
						/>
					}
				>
					{t('settings')}
				</Tabs.Tab>
			</Tabs.List>

			<Tabs.Panel value={activeSection} className="mt-5">
				<StaffUserOverviewContext.Provider value={contextValue}>
					<Outlet />
				</StaffUserOverviewContext.Provider>
			</Tabs.Panel>
		</Tabs>
	);
};
