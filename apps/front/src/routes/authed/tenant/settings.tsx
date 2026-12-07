import { Tabs } from '@radandevist/radan-ui/tabs';
import {
	createFileRoute,
	Link,
	Outlet,
	useRouterState,
} from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { getActiveSection } from '~/lib/navigation/active-section';

const SETTINGS_TAB_ROUTE_SUFFIXES = [
	'members',
	'workspaces',
	'roles',
	'security',
	'integrations',
	'billing',
] as const;

/**
 * The tenant settings home: section tabs over the general, members,
 * workspaces, roles, security, integrations and billing pages. Every section
 * is read-only for now — no settings API exists, so each surface either
 * shows the tenant identity the workspace shell already resolved or an
 * honest coming-later state.
 */
const TenantSettingsLayout = () => {
	const { t } = useTranslation('common');
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const activeSection = getActiveSection(
		pathname,
		SETTINGS_TAB_ROUTE_SUFFIXES,
		'general',
	);

	return (
		<div className="space-y-5" data-testid="tenant-settings-page">
			<Tabs value={activeSection}>
				<Tabs.List variant="underline">
					<Tabs.Tab value="general" render={<Link to="/tenant/settings" />}>
						{t('general')}
					</Tabs.Tab>
					<Tabs.Tab
						value="members"
						render={<Link to="/tenant/settings/members" />}
					>
						{t('members')}
					</Tabs.Tab>
					<Tabs.Tab
						value="workspaces"
						render={<Link to="/tenant/settings/workspaces" />}
					>
						{t('workspaces')}
					</Tabs.Tab>
					<Tabs.Tab value="roles" render={<Link to="/tenant/settings/roles" />}>
						{t('roles-and-permissions')}
					</Tabs.Tab>
					<Tabs.Tab
						value="security"
						render={<Link to="/tenant/settings/security" />}
					>
						{t('security')}
					</Tabs.Tab>
					<Tabs.Tab
						value="integrations"
						render={<Link to="/tenant/settings/integrations" />}
					>
						{t('integrations')}
					</Tabs.Tab>
					<Tabs.Tab
						value="billing"
						render={<Link to="/tenant/settings/billing" />}
					>
						{t('billing')}
					</Tabs.Tab>
				</Tabs.List>

				<Tabs.Panel value={activeSection} className="mt-5">
					<Outlet />
				</Tabs.Panel>
			</Tabs>
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant/settings')({
	// Always matched alongside a settings child (never the deepest match on
	// its own — see `deriveBreadcrumbTrail`), but the contract requires every
	// route to declare its own trail.
	staticData: {
		crumbs: () => [{ kind: 'label', labelKey: 'settings' }],
		i18nNamespaces: ['settings'],
	},
	component: TenantSettingsLayout,
});
