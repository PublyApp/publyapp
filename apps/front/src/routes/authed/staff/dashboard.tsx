import { Tabs } from '@radandevist/radan-ui/tabs';
import {
	createFileRoute,
	Link,
	Outlet,
	useRouterState,
} from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { getActiveSection } from '~/lib/navigation/active-section';

const TAB_ROUTE_SUFFIXES = ['activity', 'reports'] as const;

const StaffDashboardPage = () => {
	const { t } = useTranslation('common');
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const activeSection = getActiveSection(
		pathname,
		TAB_ROUTE_SUFFIXES,
		'overview',
	);

	return (
		<div
			className="space-y-5"
			data-testid="staff-dashboard-page"
			data-dashboard-page
		>
			<div className="space-y-1" data-testid="staff-dashboard-heading">
				<h1 className="text-[22px] font-semibold leading-7 tracking-[-0.01em] text-foreground">
					{t('dashboard')}
				</h1>
			</div>

			<Tabs value={activeSection}>
				<Tabs.List variant="underline">
					<Tabs.Tab value="overview" render={<Link to="/staff/dashboard" />}>
						{t('overview')}
					</Tabs.Tab>
					<Tabs.Tab
						value="activity"
						render={<Link to="/staff/dashboard/activity" />}
					>
						{t('activity')}
					</Tabs.Tab>
					<Tabs.Tab
						value="reports"
						render={<Link to="/staff/dashboard/reports" />}
					>
						{t('reports')}
					</Tabs.Tab>
				</Tabs.List>

				{/* The page's 13px/1.45 base for every card inside the tab (#2339 fidelity). */}
				<Tabs.Panel
					value={activeSection}
					className="mt-3 text-[13px] leading-[1.45]"
				>
					<Outlet />
				</Tabs.Panel>
			</Tabs>
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/dashboard')({
	// Always matched alongside an index/activity/reports child (never the
	// deepest match on its own — see `deriveBreadcrumbTrail`), but the
	// contract requires every route to declare its own trail.
	staticData: { crumbs: () => [{ kind: 'label', labelKey: 'nav-dashboard' }] },
	component: StaffDashboardPage,
});
