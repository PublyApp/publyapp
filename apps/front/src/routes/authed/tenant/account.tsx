import { createFileRoute, Outlet } from '@tanstack/react-router';

// #818 F8: only the built Profile section renders, so there is no tab bar
// (a bar of one tab is noise). Security and Notifications keep their routes
// registered (deep links work) and get a bar back when their APIs exist.
const TenantAccountLayout = () => (
	<div className="space-y-5" data-testid="tenant-account-page">
		<Outlet />
	</div>
);

export const Route = createFileRoute('/_authed-layout/tenant/account')({
	// Always matched alongside a profile/security/notifications child (never
	// the deepest match on its own — see `deriveBreadcrumbTrail`), but the
	// contract requires every route to declare its own trail.
	staticData: {
		crumbs: () => [{ kind: 'label', labelKey: 'account-settings' }],
		i18nNamespaces: ['account'],
	},
	component: TenantAccountLayout,
});
