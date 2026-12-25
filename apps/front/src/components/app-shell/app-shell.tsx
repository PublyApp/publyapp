import {
	IconChevronRight,
	IconLayoutSidebar,
	IconMenu2,
} from '@tabler/icons-react';
import { Link, useMatches } from '@tanstack/react-router';
import {
	Fragment,
	useEffect,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '~/components/ui/button';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { SHELL_SCROLL_ID } from '~/lib/navigation/shell-scroll';
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';

import logoSvg from '../../assets/gray-ui/logo.svg';
import { useMediaQuery } from '../../lib/hooks/use-media-query';
import type {
	CrumbSpec,
	MatchForBreadcrumbs,
} from '../../lib/navigation/breadcrumbs';
import { deriveBreadcrumbTrail } from '../../lib/navigation/breadcrumbs';
import { EntityCrumb } from '../../lib/navigation/entity-crumb';
import {
	getActiveRailItem,
	getPanelSectionPathname,
	getRailItemsForPath,
	getSecondaryPanelItems,
	getShellScope,
	isSecondaryPanelItemActive,
	shouldShowSecondaryPanel,
} from '../../lib/navigation/route-metadata';
import type {
	AppRouteMetadata,
	SecondaryPanelItem,
} from '../../lib/navigation/route-metadata';
import { usePermissions } from '../../lib/permissions/use-permissions';
import { useUiStore } from '../../lib/store/ui-store';
import { PanelLinkBone, RailLinkBone } from './_nav-bones';
import { NeedsReconnectBanner } from './_needs-reconnect-banner';
import { ThemeToggle } from './theme/theme-toggle';
import { AppShellUserMenu } from './user-menu';

type AppShellMode = 'authed';

/** Only the keys secondary-panel items can filter on (e.g. tenants' status). */
type AppShellSearch = Record<string, unknown>;

type AppShellProps = {
	children: ReactNode;
	mode?: AppShellMode;
	pathname?: string;
	search?: AppShellSearch;
};

const AppShellNavigation = ({
	children,
	pathname,
	search,
}: {
	children: ReactNode;
	pathname: string;
	search: AppShellSearch;
}) => (
	<AuthedWorkspaceShell pathname={pathname} search={search}>
		{children}
	</AuthedWorkspaceShell>
);

const RailLink = ({
	item,
	isActive,
	onNavigate,
	showLabel = false,
}: {
	item: AppRouteMetadata;
	isActive: boolean;
	onNavigate?: () => void;
	/** The mobile drawer renders a full-width sheet, where a column of bare
	 * icon glyphs is ambiguous — show the label inline there instead of
	 * relying solely on `aria-label` (r3-shell-F6). */
	showLabel?: boolean;
}) => {
	const { t } = useTranslation('common');
	const Icon = item.Icon;

	if (showLabel) {
		return (
			<Link
				to={item.path}
				activeOptions={{ exact: true }}
				aria-current={isActive ? 'page' : undefined}
				onClick={onNavigate}
				data-rail-item={item.id}
				data-active={isActive ? 'true' : undefined}
				className="app-shell-secondary-nav-link"
			>
				<Icon aria-hidden="true" className="size-4 shrink-0" />
				<span className="app-shell-secondary-nav-label">
					{t(item.labelKey)}
				</span>
			</Link>
		);
	}

	return (
		<Link
			to={item.path}
			activeOptions={{ exact: true }}
			aria-label={t(item.labelKey)}
			aria-current={isActive ? 'page' : undefined}
			onClick={onNavigate}
			data-rail-item={item.id}
			data-active={isActive ? 'true' : undefined}
			className="app-shell-rail-link"
		>
			<Icon aria-hidden="true" className="size-[17px]" />
		</Link>
	);
};

type RailEntriesProps = {
	items: AppRouteMetadata[];
	activeRouteId: string | undefined;
	/** The member's permissions are in flight: a gated entry is a bone. */
	isResolvingPermissions: boolean;
	onNavigate?: () => void;
	showLabel?: boolean;
};

const RailEntries = ({
	items,
	activeRouteId,
	isResolvingPermissions,
	onNavigate,
	showLabel = false,
}: RailEntriesProps) => {
	const EntryBone = showLabel ? PanelLinkBone : RailLinkBone;

	return items.map((item) =>
		isResolvingPermissions && item.visibility === 'permission-gated' ? (
			<EntryBone key={item.id} />
		) : (
			<RailLink
				key={item.id}
				item={item}
				isActive={activeRouteId === item.id}
				onNavigate={onNavigate}
				showLabel={showLabel}
			/>
		),
	);
};

const SecondaryPanelNavItem = ({
	item,
	pathname,
	search,
	onNavigate,
}: {
	item: SecondaryPanelItem;
	pathname: string;
	search: AppShellSearch;
	onNavigate?: () => void;
}) => {
	const { t } = useTranslation('common');
	const isActive = isSecondaryPanelItemActive(item, pathname, search);
	const Icon = item.Icon;

	return (
		<Link
			to={item.path}
			search={(prev: AppShellSearch) => ({
				...prev,
				...item.search,
				status: item.search?.status,
				cursor: undefined,
			})}
			activeOptions={{ exact: true }}
			onClick={onNavigate}
			aria-current={isActive ? 'page' : undefined}
			className="app-shell-secondary-nav-link"
			data-active={isActive ? 'true' : undefined}
		>
			<Icon aria-hidden="true" className="size-4 shrink-0" />
			<span className="app-shell-secondary-nav-label">{t(item.labelKey)}</span>
		</Link>
	);
};

const SecondaryPanelHeader = ({ title }: { title: string | null }) => (
	<div className="app-shell-secondary-header">
		<h2 className="app-shell-secondary-title" id="app-shell-secondary-heading">
			{title}
		</h2>
	</div>
);

/**
 * The mobile nav drawer's open state. A navigation must not reopen into a
 * stale drawer: it closes during render when the URL changes (adjusting state
 * on a prop change), not in an effect.
 */
const useMobileNavDrawer = (pathname: string) => {
	const [isOpen, setIsOpen] = useState(false);
	const [drawerPathname, setDrawerPathname] = useState(pathname);
	if (drawerPathname !== pathname) {
		setDrawerPathname(pathname);
		setIsOpen(false);
	}

	return [isOpen, setIsOpen] as const;
};

/**
 * `true` two animation frames after hydration, so the panel's open/close
 * transition never plays for the initial server-rendered state.
 */
const usePanelMotionReady = (): boolean => {
	const [isReady, setIsReady] = useState(false);

	useEffect(() => {
		let readyFrameId: number | null = null;
		const hydrationFrameId = window.requestAnimationFrame(() => {
			readyFrameId = window.requestAnimationFrame(() => {
				setIsReady(true);
			});
		});

		return () => {
			window.cancelAnimationFrame(hydrationFrameId);
			if (readyFrameId !== null) {
				window.cancelAnimationFrame(readyFrameId);
			}
		};
	}, []);

	return isReady;
};

/** Rail wiring (Facade over the permissions facade + route metadata): the
 * active entry and the entries the member may see. */
const useShellRail = (pathname: string, isTenantSurface: boolean) => {
	const activeRoute = getActiveRailItem(pathname);
	// #142 — the tenant rail narrows to what the signed-in member may use.
	// Permissions come from the permissions facade per resolved workspace
	// tenant. While they are in flight a gated entry is a bone; when they
	// cannot be known (failure, no workspace chosen) the FULL rail renders —
	// every gate stays enforced server-side anyway.
	// preload-exempt: session-stable shell chrome (staleTime Infinity), fetched once per workspace tenant
	const tenantPermissions = usePermissions({ enabled: isTenantSurface });
	const railItems = getRailItemsForPath(pathname, {
		permissions:
			tenantPermissions.status === 'ready' ? tenantPermissions : undefined,
	});

	return {
		activeRoute,
		railItems,
		isResolvingPermissions:
			isTenantSurface && tenantPermissions.status === 'pending',
	};
};

/** The tenant-only banner stack: renders nothing on a staff surface. */
const TenantSurfaceBanners = ({ enabled }: { enabled: boolean }) => {
	// preload-exempt: the shell mounts the workspace picker itself (observer present) and the /tenant layout spec declares it
	const workspaceTenantId = useResolvedWorkspaceTenantId({ enabled });
	if (!enabled || workspaceTenantId === null) {
		return null;
	}

	return <NeedsReconnectBanner tenantId={workspaceTenantId} />;
};

/** #2291 M4: the panel heading names the page the user is actually on
 * (« Membres du staff », « Profils », « Rapports » …), never the broader
 * module label that the H1 does not repeat. Filter-shortcut variants carry a
 * `search` and are skipped: their label describes a filter, not the section,
 * so a filtered URL falls back to the rail item's section label. */
const useSecondaryPanelTitle = (
	pathname: string,
	search: AppShellSearch,
	secondaryItems: SecondaryPanelItem[],
	activeRoute: AppRouteMetadata | undefined,
): string | null => {
	const { t } = useTranslation('common');
	const activeSecondaryItem = secondaryItems.find(
		(item) =>
			item.search === undefined &&
			isSecondaryPanelItemActive(item, pathname, search),
	);
	if (activeSecondaryItem) {
		return t(activeSecondaryItem.labelKey);
	}
	if (activeRoute) {
		return t(activeRoute.labelKey);
	}

	return null;
};

const SecondaryPanelNav = ({
	items,
	pathname,
	search,
	onNavigate,
	className,
}: {
	items: SecondaryPanelItem[];
	pathname: string;
	search: AppShellSearch;
	onNavigate?: () => void;
	className: string;
}) => {
	const { t } = useTranslation('common');

	return (
		<nav className={className} aria-label={t('nav-secondary')}>
			{items.map((item) => (
				<SecondaryPanelNavItem
					key={item.id}
					item={item}
					pathname={pathname}
					search={search}
					onNavigate={onNavigate}
				/>
			))}
		</nav>
	);
};

type SecondaryPanelProps = {
	show: boolean;
	title: string | null;
	sectionTitle: string | null;
	pageOwnsNav: boolean;
	items: SecondaryPanelItem[];
	pathname: string;
	search: AppShellSearch;
};

/** The slot a list page portals its own panel into. */
const PAGE_PANEL_ID = 'app-shell-page-panel';

const readPagePanelFilled = (): boolean =>
	document.getElementById(PAGE_PANEL_ID)?.hasChildNodes() ?? false;

const subscribeToPagePanel = (onChange: () => void) => {
	const slot = document.getElementById(PAGE_PANEL_ID);
	if (!slot) {
		return () => {};
	}
	const observer = new MutationObserver(onChange);
	observer.observe(slot, { childList: true });

	return () => observer.disconnect();
};

/** Whether the page has filled the slot of the component that calls this. An
 * observer reports before the next paint, so the stand-in links and the page's
 * panel never show together. */
const usePagePanelFilled = (): boolean =>
	useSyncExternalStore(subscribeToPagePanel, readPagePanelFilled, () => false);

/** The panel of a page that brings its own: the page's panel repeats the
 * section links (with their real counters) and its filter groups, so no
 * section header stands above it. Until the page fills its slot (or if it
 * never does, on an error), the section links stand in for it. */
const PageOwnedPanelBody = ({
	title,
	sectionTitle,
	items,
	pathname,
	search,
}: Omit<SecondaryPanelProps, 'show' | 'pageOwnsNav'>) => {
	const isPagePanelFilled = usePagePanelFilled();

	return (
		<>
			{/* For assistive tech only. */}
			<h2 id="app-shell-secondary-heading" className="sr-only">
				{title}
			</h2>
			<div id={PAGE_PANEL_ID} className="app-shell-page-panel" />
			{isPagePanelFilled ? null : (
				<>
					<div className="app-shell-secondary-header">
						<div className="app-shell-secondary-title">{sectionTitle}</div>
					</div>
					<SecondaryPanelNav
						className="app-shell-secondary-nav"
						items={items}
						pathname={getPanelSectionPathname(pathname)}
						search={search}
					/>
				</>
			)}
		</>
	);
};

const SecondaryPanelBody = ({
	title,
	items,
	pathname,
	search,
}: Pick<SecondaryPanelProps, 'title' | 'items' | 'pathname' | 'search'>) => (
	<>
		<SecondaryPanelHeader title={title} />
		<SecondaryPanelNav
			className="app-shell-secondary-nav"
			items={items}
			pathname={pathname}
			search={search}
		/>
		<div id={PAGE_PANEL_ID} />
	</>
);

const SecondaryPanel = ({
	show,
	pageOwnsNav,
	sectionTitle,
	...body
}: SecondaryPanelProps) => (
	<aside
		className="app-shell-secondary-panel"
		data-testid="app-shell-secondary-panel"
		aria-labelledby="app-shell-secondary-heading"
		aria-hidden={show ? undefined : true}
		inert={show ? undefined : true}
	>
		<div className="app-shell-secondary-panel-inner">
			{pageOwnsNav ? (
				<PageOwnedPanelBody sectionTitle={sectionTitle} {...body} />
			) : (
				<SecondaryPanelBody {...body} />
			)}
		</div>
	</aside>
);

const BreadcrumbCrumb = ({
	item,
	isLast,
	params,
}: {
	item: CrumbSpec;
	isLast: boolean;
	params: Record<string, string>;
}) => {
	const { t } = useTranslation('common');
	// #2291: label crumbs ellipsize like the entity crumb and expose their full
	// text on hover. The entity crumb owns its own `title` (it is the
	// user-supplied name), so the wrapper only titles the i18n label crumbs.
	const labelText = item.kind === 'entity' ? undefined : t(item.labelKey);
	const label: ReactNode =
		item.kind === 'entity' ? (
			<EntityCrumb spec={item} params={params} />
		) : (
			labelText
		);
	if (isLast) {
		return (
			<span
				aria-current="page"
				className="app-shell-breadcrumb-current"
				title={labelText}
			>
				{label}
			</span>
		);
	}
	if (item.to) {
		return (
			<Link
				to={item.to}
				className="app-shell-breadcrumb-link"
				title={labelText}
			>
				{label}
			</Link>
		);
	}

	return (
		<span className="app-shell-breadcrumb-muted" title={labelText}>
			{label}
		</span>
	);
};

const ShellBreadcrumbs = () => {
	const { t } = useTranslation('common');
	// The trail is a pure function of the current matches (i.e. of the URL),
	// never of fetched data — every dynamic path param the deepest match's
	// route declares MUST resolve to a named entity crumb (#973), and the
	// crumb COUNT here is final on the first frame regardless of whether any
	// entity name has loaded yet (see `EntityCrumb`).
	const breadcrumbMatches = useMatches({
		select: (matches): MatchForBreadcrumbs[] =>
			matches.map((match) => ({
				pathname: match.pathname,
				params: match.params as Record<string, string>,
				staticData: match.staticData,
			})),
	});
	const {
		root: breadcrumbRoot,
		tail: breadcrumbTail,
		params: breadcrumbParams,
	} = deriveBreadcrumbTrail(breadcrumbMatches);
	const breadcrumbs: readonly CrumbSpec[] = [
		{
			kind: 'label',
			labelKey: breadcrumbRoot.labelKey,
			to: breadcrumbRoot.path,
		},
		...breadcrumbTail,
	];
	// Stable per-position identity: kind + destination (or entity-query
	// marker) + ordinal. Index alone is not a key; content alone could
	// collide when a trail legitimately repeats a label at different depths.
	const breadcrumbKeys = breadcrumbs.map((item, index) => {
		const discriminator =
			item.kind === 'label' ? item.labelKey : `entity:${item.select.length}`;
		return `${discriminator}-${index}-${item.to ?? ''}`;
	});

	return (
		<nav aria-label={t('nav-breadcrumb')} className="app-shell-breadcrumbs">
			{breadcrumbs.map((item, index) => (
				<Fragment key={breadcrumbKeys[index]}>
					{index > 0 ? (
						<IconChevronRight
							aria-hidden="true"
							className="app-shell-breadcrumb-chevron"
						/>
					) : null}
					<BreadcrumbCrumb
						item={item}
						isLast={index === breadcrumbs.length - 1}
						params={breadcrumbParams}
					/>
				</Fragment>
			))}
		</nav>
	);
};

const MobileNavDrawer = ({
	open,
	onOpenChange,
	railItems,
	activeRouteId,
	isResolvingPermissions,
	secondaryItems,
	pathname,
	search,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	railItems: AppRouteMetadata[];
	activeRouteId: string | undefined;
	isResolvingPermissions: boolean;
	secondaryItems: SecondaryPanelItem[];
	pathname: string;
	search: AppShellSearch;
}) => {
	const { t } = useTranslation('common');
	const close = () => onOpenChange(false);

	return (
		<Drawer open={open} onOpenChange={onOpenChange}>
			<DrawerContent
				id="app-shell-mobile-nav-drawer"
				data-testid="app-shell-mobile-nav-drawer"
			>
				<DrawerHeader>
					<DrawerTitle>{t('nav-mobile-drawer-title')}</DrawerTitle>
				</DrawerHeader>
				<DrawerBody className="flex flex-col gap-4">
					<nav
						aria-label={t('nav-rail-primary')}
						className="flex flex-col gap-1"
					>
						<RailEntries
							items={railItems}
							activeRouteId={activeRouteId}
							isResolvingPermissions={isResolvingPermissions}
							onNavigate={close}
							showLabel
						/>
					</nav>
					{secondaryItems.length > 0 ? (
						<SecondaryPanelNav
							className="flex flex-col gap-1"
							items={secondaryItems}
							pathname={pathname}
							search={search}
							onNavigate={close}
						/>
					) : null}
				</DrawerBody>
			</DrawerContent>
		</Drawer>
	);
};

const AuthedWorkspaceShell = ({
	children,
	pathname,
	search,
}: {
	children: ReactNode;
	pathname: string;
	search: AppShellSearch;
}) => {
	const { t } = useTranslation('common');
	const sidebarOpen = useUiStore((state) => state.sidebarOpen);
	const toggleSidebarOpen = useUiStore((state) => state.toggleSidebarOpen);
	const [isMobileNavOpen, setIsMobileNavOpen] = useMobileNavDrawer(pathname);
	const isPanelMotionReady = usePanelMotionReady();
	const isTenantSurface = getShellScope(pathname) === 'tenant';
	const { activeRoute, railItems, isResolvingPermissions } = useShellRail(
		pathname,
		isTenantSurface,
	);
	const secondaryItems = getSecondaryPanelItems(pathname);
	const secondaryPanelTitle = useSecondaryPanelTitle(
		pathname,
		search,
		secondaryItems,
		activeRoute,
	);
	// List pages own their secondary panel: it repeats the section links with
	// API counts and appends the page's filter shortcuts. The static nav would
	// otherwise render the same links twice, without counters.
	const pageOwnsSecondaryNav = useMatches({
		select: (matches) =>
			matches.some(
				(match) =>
					(match.staticData as { pageOwnsSecondaryPanel?: boolean } | undefined)
						?.pageOwnsSecondaryPanel === true,
			),
	});
	// The logo is the scope home: a tenant user must never land on a staff
	// destination (review #1131 round 2 — MAJOR). `/tenant` re-resolves the
	// workspace (or shows the picker), so it is the tenant scope's root.
	const homePath = isTenantSurface ? '/tenant' : '/staff/dashboard';
	const isDesktop = useMediaQuery('(min-width: 1024px)');
	const showSecondaryPanel = shouldShowSecondaryPanel(pathname, {
		sidebarOpen,
		viewportWidth: isDesktop ? 1024 : 0,
	});
	// The secondary panel can only ever show at desktop width (see
	// shouldShowSecondaryPanel's viewportWidth >= 1024 requirement) — below
	// that, toggling the panel changes nothing visible. Gate the toggle button
	// on the same condition so it isn't rendered lying about its own effect
	// between 768px and 1023px. Panel state is driven by `sidebarOpen` for all
	// route classes, and route-type state switching is intentionally gone.
	const hasSecondaryPanel = isDesktop && secondaryItems.length >= 2;

	return (
		<div
			className="app-shell-workspace"
			data-testid="app-shell-shell"
			data-mode="authed"
			data-has-secondary-panel={hasSecondaryPanel ? 'true' : undefined}
			data-panel-open={showSecondaryPanel ? 'true' : 'false'}
			data-motion-ready={isPanelMotionReady ? 'true' : undefined}
		>
			<nav
				className="app-shell-rail"
				aria-label={t('nav-rail-primary')}
				data-testid="app-shell-rail"
			>
				<Link
					to={homePath}
					className="app-shell-rail-logo"
					aria-label={t('nav-workspace-home')}
				>
					<img src={logoSvg} alt="PublyApp" className="size-8" />
				</Link>
				<div className="app-shell-rail-links">
					<RailEntries
						items={railItems}
						activeRouteId={activeRoute?.id}
						isResolvingPermissions={isResolvingPermissions}
					/>
				</div>
				<div className="app-shell-rail-spacer" />
			</nav>
			{hasSecondaryPanel ? (
				<SecondaryPanel
					show={showSecondaryPanel}
					title={secondaryPanelTitle}
					sectionTitle={activeRoute ? t(activeRoute.labelKey) : null}
					pageOwnsNav={pageOwnsSecondaryNav}
					items={secondaryItems}
					pathname={pathname}
					search={search}
				/>
			) : null}
			<div className="app-shell-body">
				<header className="app-shell-topbar" data-testid="app-shell-topbar">
					<div className="app-shell-topbar-left">
						<Button
							size="icon-sm"
							variant="ghost"
							aria-label={
								isMobileNavOpen ? t('nav-close-menu') : t('nav-open-menu')
							}
							aria-expanded={isMobileNavOpen}
							onClick={() => setIsMobileNavOpen(true)}
							className="app-shell-mobile-nav-toggle flex md:hidden"
							data-testid="app-shell-mobile-nav-toggle"
						>
							<IconMenu2 aria-hidden="true" className="size-[18px]" />
						</Button>
						{hasSecondaryPanel ? (
							<>
								<Button
									size="icon-sm"
									variant="ghost"
									aria-label={
										sidebarOpen
											? t('collapse-navigation-panel')
											: t('expand-navigation-panel')
									}
									onClick={toggleSidebarOpen}
									className="app-shell-sidebar-toggle"
									data-testid="app-shell-sidebar-toggle"
								>
									<IconLayoutSidebar
										aria-hidden="true"
										className="size-[18px]"
									/>
								</Button>
								<div className="app-shell-topbar-separator" />
							</>
						) : null}
						<ShellBreadcrumbs />
					</div>
					<div className="app-shell-topbar-right">
						<ThemeToggle className="app-shell-topbar-action-btn" />
						<div className="app-shell-topbar-separator" />
						<AppShellUserMenu />
					</div>
				</header>
				<TenantSurfaceBanners enabled={isTenantSurface} />
				<main
					className="app-shell-main"
					data-scroll-restoration-id={SHELL_SCROLL_ID}
				>
					{children}
				</main>
			</div>
			<MobileNavDrawer
				open={isMobileNavOpen}
				onOpenChange={setIsMobileNavOpen}
				railItems={railItems}
				activeRouteId={activeRoute?.id}
				isResolvingPermissions={isResolvingPermissions}
				secondaryItems={secondaryItems}
				pathname={pathname}
				search={search}
			/>
		</div>
	);
};

export const AppShell = ({
	children,
	pathname = '/',
	search = {},
}: AppShellProps) => (
	<AppShellNavigation pathname={pathname} search={search}>
		{children}
	</AppShellNavigation>
);
