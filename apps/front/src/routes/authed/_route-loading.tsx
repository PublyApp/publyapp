import { IconLoader2 } from '@tabler/icons-react';
import { isTenantPortalPath } from '~/lib/navigation/route-shell';

import { AuthedRouteContentSkeleton } from './_route-content-skeleton';

export const AuthedRouteLoading = ({ pathname }: { pathname: string }) => {
	// Only the exact `/tenant` portal root renders bare (RoutedShell
	// bypasses the AppShell for it — see `isTenantPortalPath` in
	// route-shell), so its loading surface is a full-viewport centered
	// loader. Tenant CHILD paths mount inside the AppShell and get the
	// normal AppShell-shaped content skeleton.
	if (isTenantPortalPath(pathname)) {
		return (
			<div className="flex min-h-svh items-center justify-center">
				<IconLoader2
					aria-hidden="true"
					className="size-8 animate-spin text-muted-foreground"
				/>
			</div>
		);
	}

	return <AuthedRouteContentSkeleton />;
};
