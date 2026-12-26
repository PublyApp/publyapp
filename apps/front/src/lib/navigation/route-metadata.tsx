import {
	IconActivity,
	IconAlertTriangle,
	IconBuilding,
	IconCalendarEvent,
	IconClock,
	IconFileSearch,
	IconLayoutDashboard,
	IconReportAnalytics,
	IconServerBolt,
	IconSettings,
	IconSettingsAutomation,
	IconShieldCheck,
	IconShieldLock,
	IconStack2,
	IconUserCircle,
	IconUserPlus,
	IconUsers,
} from '@tabler/icons-react';
import type { TablerIcon } from '@tabler/icons-react';
import {
	TENANT_PERMISSION,
	type EffectivePermissions,
	type PermissionKey,
} from '~/lib/permissions/effective-permissions';
import type { FileRouteTypes } from '~/routeTree.gen';

export type ShellScope = 'staff' | 'tenant';

/** Every literal here must be a real, registered route — no dead links. */
export type AppRoutePath = FileRouteTypes['to'];

type SecondaryPanelItemSearch = {
	status?: 'pending' | 'active' | 'suspended';
};

export type SecondaryPanelItem = {
	id: string;
	labelKey: string;
	path: AppRoutePath;
	Icon: TablerIcon;
	/** Search params the link must set (and that isActive must match), e.g. a status filter. */
	search?: SecondaryPanelItemSearch;
};

type RouteId =
	| 'dashboard'
	| 'tenants'
	| 'staff'
	| 'jobs'
	| 'account'
	| 'settings'
	| 'posts'
	| 'organizations';

/**
 * Who may see this rail entry. Declaring it is MANDATORY: an entry cannot
 * omit it, so "visible to everyone" must be written as `public` rather than
 * implied by an absent field. This closes the #1629 default — a forgotten
 * declaration now fails compilation (or the visibility contract test) instead
 * of silently producing an always-visible entry.
 *
 * - `'public'` — the entry is legitimately open to every signed-in member of
 *   the scope (e.g. the personal `Account` rail, which every member owns).
 *   No permission key applies. This is the ONLY way to express "no gate".
 * - `'permission-gated'` — the entry requires every key in
 *   `requiredPermissions`. Hiding is UI-convenience ONLY; the server
 *   independently enforces each gate behind those keys (#142).
 *
 * The two values are expressed as literal discriminants on `AppRouteMetadata`
 * (see the `visibility` field of each union variant); the standalone
 * `RailVisibility` alias is intentionally dropped so an incoherent entry
 * cannot be described by a name that hides the coupling to `requiredPermissions`.
 */

type RailItemBase = {
	id: RouteId;
	labelKey: string;
	scope: ShellScope;
	path: AppRoutePath;
	Icon: TablerIcon;
	matchPrefixes: string[];
	secondaryItems: SecondaryPanelItem[];
};

/**
 * A rail entry is one of two mutually-exclusive shapes, discriminated by
 * `visibility`. The union makes an INCOHERENT entry unexpressible (#1633):
 *
 * - `'public'` — open to every signed-in member of the scope. It carries NO
 *   permission keys (`requiredPermissions` is the empty tuple `readonly []`),
 *   so there is nothing to grant and the entry can never silently hide a gate
 *   behind an ignored list.
 * - `'permission-gated'` — requires every key in `requiredPermissions`, which
 *   MUST be non-empty (`readonly [string, ...string[]]`). An empty list would
 *   vacuously satisfy "all required keys are granted" and render as visible to
 *   everyone while declaring itself barred, so the type forbids it outright.
 *
 * A `public` entry with keys, or a `permission-gated` entry with an empty
 * list, cannot be written — the #1633 incoherence is closed at the type level,
 * not by a test that might happen to share the same dataset. Declaring
 * `visibility` stays MANDATORY; `requiredPermissions` stays present on both
 * variants so the filter and the contract tests keep reading it uniformly.
 */
export type AppRouteMetadata =
	| (RailItemBase & {
			/** Open to every member of the scope; MUST NOT declare any permission. */
			visibility: 'public';
			requiredPermissions: readonly [];
	  })
	| (RailItemBase & {
			/** Requires every key below; the list MUST be non-empty. */
			visibility: 'permission-gated';
			/**
			 * Permission keys (from the scope-auth-data `permissions` list) the
			 * signed-in user must hold for this entry to render. MUST mirror a gate
			 * the API enforces server-side on the underlying surface (#142). Hiding a
			 * menu entry is convenience, NOT authorization.
			 */
			requiredPermissions: readonly [PermissionKey, ...PermissionKey[]];
	  });

// -- Secondary panel rows
// Every path below is registered in src/routes.ts — nothing here may point at
// a route that doesn't exist yet (add the route first, then the nav entry).

const DASHBOARD_MODULE_ITEMS: SecondaryPanelItem[] = [
	{
		id: 'dashboard-overview',
		labelKey: 'nav-dashboard-overview',
		path: '/staff/dashboard',
		Icon: IconLayoutDashboard,
	},
	{
		id: 'dashboard-activity',
		labelKey: 'nav-dashboard-activity',
		path: '/staff/dashboard/activity',
		Icon: IconActivity,
	},
	{
		id: 'dashboard-reports',
		labelKey: 'nav-dashboard-reports',
		path: '/staff/dashboard/reports',
		Icon: IconReportAnalytics,
	},
];

/** The one icon of each staff section: its shell link and its page panel both
 * read it here, so neither changes when one replaces the other. */
export const STAFF_SECTION_ICONS = {
	staff: IconUsers,
	invitations: IconUserPlus,
	roles: IconShieldLock,
	audit: IconFileSearch,
} as const satisfies Record<string, TablerIcon>;

/** Same as `STAFF_SECTION_ICONS`, for the jobs sections. */
export const JOBS_SECTION_ICONS = {
	queue: IconStack2,
	dead: IconAlertTriangle,
	system: IconSettingsAutomation,
} as const satisfies Record<string, TablerIcon>;

const STAFF_MODULE_ITEMS: SecondaryPanelItem[] = [
	{
		id: 'staff-all-users',
		labelKey: 'nav-staff-all-users',
		path: '/staff/staff-users',
		Icon: STAFF_SECTION_ICONS.staff,
	},
	{
		id: 'staff-invitations',
		labelKey: 'nav-staff-invitations',
		path: '/staff/invitations',
		Icon: STAFF_SECTION_ICONS.invitations,
	},
	{
		id: 'staff-roles',
		labelKey: 'nav-staff-roles',
		path: '/staff/roles',
		Icon: STAFF_SECTION_ICONS.roles,
	},
	{
		id: 'staff-audit-logs',
		labelKey: 'nav-staff-audit-logs',
		path: '/staff/audit-logs',
		Icon: STAFF_SECTION_ICONS.audit,
	},
];

const TENANTS_MODULE_ITEMS: SecondaryPanelItem[] = [
	{
		id: 'tenants-all',
		labelKey: 'nav-tenants-all',
		path: '/staff/tenants',
		Icon: IconBuilding,
	},
	{
		id: 'tenants-active',
		labelKey: 'nav-tenants-active',
		path: '/staff/tenants',
		search: { status: 'active' },
		Icon: IconShieldCheck,
	},
	{
		id: 'tenants-pending',
		labelKey: 'nav-tenants-pending',
		path: '/staff/tenants',
		search: { status: 'pending' },
		Icon: IconClock,
	},
	{
		id: 'tenants-suspended',
		labelKey: 'nav-tenants-suspended',
		path: '/staff/tenants',
		search: { status: 'suspended' },
		Icon: IconShieldLock,
	},
];

const JOBS_MODULE_ITEMS: SecondaryPanelItem[] = [
	{
		id: 'jobs-queue',
		labelKey: 'nav-staff-jobs-queue',
		path: '/staff/jobs',
		Icon: JOBS_SECTION_ICONS.queue,
	},
	{
		id: 'jobs-dead-letter',
		labelKey: 'nav-staff-jobs-dead-letter',
		path: '/staff/jobs/dead-letter',
		Icon: JOBS_SECTION_ICONS.dead,
	},
	{
		id: 'jobs-system',
		labelKey: 'nav-staff-jobs-system',
		path: '/staff/jobs/system-jobs',
		Icon: JOBS_SECTION_ICONS.system,
	},
];

const itemPathname = (item: SecondaryPanelItem): string => item.path;

const itemPathnames = (items: SecondaryPanelItem[]): string[] =>
	items.map(itemPathname);

const STAFF_ROUTES: AppRouteMetadata[] = [
	{
		id: 'dashboard',
		labelKey: 'nav-dashboard',
		scope: 'staff',
		path: '/staff/dashboard',
		Icon: IconLayoutDashboard,
		matchPrefixes: [
			'/staff/dashboard',
			...itemPathnames(DASHBOARD_MODULE_ITEMS),
		],
		secondaryItems: DASHBOARD_MODULE_ITEMS,
		// Staff surfaces carry no module-level gate today; the staff rail stays
		// unconditioned until a staff permission taxonomy exists (#142). Every
		// signed-in member of the staff scope may see it, so it is 'public'.
		visibility: 'public',
		requiredPermissions: [],
	},
	{
		id: 'tenants',
		labelKey: 'nav-tenants',
		scope: 'staff',
		path: '/staff/tenants',
		Icon: IconBuilding,
		matchPrefixes: ['/staff/tenants'],
		secondaryItems: TENANTS_MODULE_ITEMS,
		visibility: 'public',
		requiredPermissions: [],
	},
	{
		id: 'staff',
		labelKey: 'nav-staff',
		scope: 'staff',
		path: '/staff/staff-users',
		Icon: IconUsers,
		matchPrefixes: [
			'/staff/staff-users',
			'/staff/invitations',
			'/staff/roles',
			// Redirects to `/staff/roles`.
			'/staff/profiles',
			'/staff/audit-logs',
		],
		secondaryItems: STAFF_MODULE_ITEMS,
		visibility: 'public',
		requiredPermissions: [],
	},
	{
		id: 'jobs',
		labelKey: 'nav-staff-jobs',
		scope: 'staff',
		path: '/staff/jobs',
		Icon: IconServerBolt,
		matchPrefixes: ['/staff/jobs'],
		secondaryItems: JOBS_MODULE_ITEMS,
		visibility: 'public',
		requiredPermissions: [],
	},
];

const ACCOUNT_MODULE_ITEMS: SecondaryPanelItem[] = [
	{
		id: 'account-profile',
		labelKey: 'profile',
		path: '/tenant/account',
		Icon: IconUserCircle,
	},
	// Security is back (#1503): password change and own sessions now have APIs.
	// Notifications stays hidden until a preferences endpoint exists (#818 F8);
	// its route stays registered, so deep links keep working.
	{
		id: 'account-security',
		labelKey: 'security',
		path: '/tenant/account/security',
		Icon: IconShieldLock,
	},
];

// The tenant workspace sections — the rail's primary entries for tenant
// users. Their child routes (e.g. the account sections) are covered by the
// module's matchPrefixes; the account module also carries its children as
// secondary panel rows, mirroring the staff modules.
// #818 F8: Organizations is hidden from the rail until an organizations API
// exists (the page itself is an honest read-only surface and stays reachable
// by deep link). It tracks its build work in its own issue.
const TENANT_ROUTES: AppRouteMetadata[] = [
	{
		id: 'account',
		labelKey: 'account',
		scope: 'tenant',
		path: '/tenant/account',
		Icon: IconUserCircle,
		matchPrefixes: ['/tenant/account'],
		secondaryItems: ACCOUNT_MODULE_ITEMS,
		// The personal settings rail — every signed-in tenant member owns their
		// own profile, so no permission key applies. 'public' is the ONLY way to
		// express "no gate" (#1629): a forgotten declaration must not fall back
		// to visible-by-default.
		visibility: 'public',
		requiredPermissions: [],
	},
	{
		id: 'settings',
		labelKey: 'settings',
		scope: 'tenant',
		path: '/tenant/settings',
		Icon: IconSettings,
		matchPrefixes: ['/tenant/settings'],
		secondaryItems: [],
		// Mirrors the canonical tenant-module gate (TenantModulePermissionsForTenant
		// → `modules.access_settings`), the same key the settings surface is
		// governed by server-side.
		visibility: 'permission-gated',
		requiredPermissions: [TENANT_PERMISSION.accessSettings],
	},
	{
		id: 'posts',
		labelKey: 'posts',
		scope: 'tenant',
		path: '/tenant/posts',
		Icon: IconCalendarEvent,
		matchPrefixes: ['/tenant/posts'],
		secondaryItems: [],
		// Deliberately NOT a `modules.access_*` key: this is the exact key
		// `.WithTenantPermission([AppPermissions.Tenant.Posts.VIEW])` enforces on
		// GET /posts, so a hidden rail entry and a direct URL hit fail on the
		// same missing grant (the #142 invariant the API spec pins).
		visibility: 'permission-gated',
		requiredPermissions: [TENANT_PERMISSION.postsView],
	},
];

const isPathPrefix = (pathname: string, prefix: string): boolean =>
	pathname === prefix || pathname.startsWith(`${prefix}/`);

const matchPath = (pathname: string, prefixes: string[]): boolean =>
	prefixes.some((prefix) => isPathPrefix(pathname, prefix));

export const getShellScope = (pathname: string): ShellScope | undefined => {
	if (isPathPrefix(pathname, '/staff')) {
		return 'staff';
	}

	if (isPathPrefix(pathname, '/tenant')) {
		return 'tenant';
	}

	return undefined;
};

export const getRailItems = (scope: ShellScope): AppRouteMetadata[] => {
	if (scope === 'staff') {
		return STAFF_ROUTES;
	}
	return TENANT_ROUTES;
};

export type RailPermissionOptions = {
	/**
	 * The signed-in user's effective permissions for the current scope. When
	 * omitted, NO filtering happens — pre-permission callers (unit tests,
	 * shells that render before the permissions land) keep seeing the full
	 * rail.
	 */
	permissions?: EffectivePermissions;
};

/**
 * Keeps only the entries visible to the signed-in user. An entry is visible
 * when its `visibility` is `'public'` (legitimately open to every member of
 * the scope) or when `visibility` is `'permission-gated'` AND every key in
 * `requiredPermissions` is granted. An entry with no declared visibility can
 * never reach here (#1629: omission is a compile/contract error, never
 * "visible by default"). This is a UI-convenience filter ONLY; the server
 * independently enforces every gate behind these keys (#142).
 */
export const filterRailItemsByPermissions = (
	items: AppRouteMetadata[],
	permissions: EffectivePermissions,
): AppRouteMetadata[] =>
	items.filter(
		(item) =>
			item.visibility === 'public' ||
			(item.visibility === 'permission-gated' &&
				permissions.can(...item.requiredPermissions)),
	);

export const getRailItemsForPath = (
	pathname: string,
	options?: RailPermissionOptions,
): AppRouteMetadata[] => {
	const scope = getShellScope(pathname);
	if (!scope) {
		return [];
	}

	const items = getRailItems(scope);
	const permissions = options?.permissions;
	if (!permissions) {
		return items;
	}

	return filterRailItemsByPermissions(items, permissions);
};

const getActiveAppRoute = (pathname: string): AppRouteMetadata | undefined => {
	const scope = getShellScope(pathname);
	if (!scope) {
		return undefined;
	}

	return getRailItems(scope)
		.filter((route) => matchPath(pathname, route.matchPrefixes))
		.sort((a, b) => b.path.length - a.path.length)[0];
};

/** The page whose frame a pathname shows: `/staff` only redirects to the
 * dashboard, so its loading view is the dashboard's. */
export const getFramePathname = (pathname: string): string =>
	normalizeActivePathname(pathname) === '/staff'
		? '/staff/dashboard'
		: pathname;

export const getActiveRailItem = (
	pathname: string,
): AppRouteMetadata | undefined => {
	return getActiveAppRoute(pathname);
};

export const getSecondaryPanelItems = (
	pathname: string,
): SecondaryPanelItem[] => {
	return getActiveRailItem(pathname)?.secondaryItems ?? [];
};

/**
 * The router can hand back a trailing slash (or an explicit `/index` segment)
 * for an index route — `/staff/dashboard/`, `/staff/jobs/index`. Both name the
 * same page as the nav entry's canonical path, so the comparison normalises
 * them instead of leaving the entry unlit on its own page.
 */
const normalizeActivePathname = (pathname: string): string => {
	const withoutTrailingSlashes = pathname.replace(/\/+$/, '');
	if (withoutTrailingSlashes.endsWith('/index')) {
		return withoutTrailingSlashes.slice(0, -'/index'.length);
	}
	return withoutTrailingSlashes;
};

/**
 * A panel item is active only on its EXACT pathname (normalised for index
 * routes), and only when its declared search (e.g. a status filter) matches
 * the current search — so "Overview" never stays lit on Activity/Reports,
 * "All organisations" never lights up alongside a status row, and a nested
 * row (e.g. the account Profile row) never stays lit on its children's routes.
 */
export const isSecondaryPanelItemActive = (
	item: SecondaryPanelItem,
	pathname: string,
	search: Record<string, unknown>,
): boolean => {
	const matchesPath =
		normalizeActivePathname(pathname) === normalizeActivePathname(item.path);
	const itemStatus = item.search?.status;
	const currentStatus =
		typeof search.status === 'string' ? search.status : undefined;

	return matchesPath && itemStatus === currentStatus;
};

/** The address of the section a page belongs to: a page nested in a section
 * (`/staff/roles/<id>/users`) gives the section's own (`/staff/roles`). */
export const getPanelSectionPathname = (pathname: string): string =>
	itemPathnames(getSecondaryPanelItems(pathname))
		.filter((path) => isPathPrefix(pathname, path))
		.sort((a, b) => b.length - a.length)[0] ?? pathname;

/**
 * A detail page sits in a section but is not one of its entries: a record,
 * its form, a tab of a record. Entries are the rail's and the panel's own
 * addresses (lists, overviews), which is where a detail page leads back to.
 */
export const isDetailPage = (pathname: string): boolean => {
	const section = getActiveRailItem(pathname);
	if (!section) {
		return false;
	}
	const here = normalizeActivePathname(pathname);

	return ![section.path, ...itemPathnames(section.secondaryItems)].some(
		(path) => normalizeActivePathname(path) === here,
	);
};
