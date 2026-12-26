import { AppShell as Frame } from '@radandevist/radan-ui/app-shell';
import { PhoneTopBar } from '@radandevist/radan-ui/phone-top-bar';
import { IconChevronRight, IconMenu2 } from '@tabler/icons-react';
import { Link, useMatches } from '@tanstack/react-router';
import {
	Fragment,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { SHELL_SCROLL_ID } from '~/lib/navigation/shell-scroll';
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';
import { cn } from '~/lib/utils';

import logoSvg from '../../assets/gray-ui/logo.svg';
import type {
	CrumbSpec,
	MatchForBreadcrumbs,
} from '../../lib/navigation/breadcrumbs';
import {
	deriveParentPath,
	deriveTrailCrumbs,
} from '../../lib/navigation/breadcrumbs';
import { EntityCrumb } from '../../lib/navigation/entity-crumb';
import { usePanelState } from '../../lib/navigation/panel-state';
import {
	getActiveRailItem,
	getPanelSectionPathname,
	getRailItemsForPath,
	getSecondaryPanelItems,
	getShellScope,
	isDetailPage,
	isSecondaryPanelItemActive,
} from '../../lib/navigation/route-metadata';
import type {
	AppRouteMetadata,
	SecondaryPanelItem,
} from '../../lib/navigation/route-metadata';
import {
	useBackToParent,
	useTrackVisitedPaths,
} from '../../lib/navigation/use-back-to-parent';
import { usePermissions } from '../../lib/permissions/use-permissions';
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
	inDrawer,
}: {
	item: AppRouteMetadata;
	isActive: boolean;
	inDrawer: boolean;
}) => {
	const { t } = useTranslation('common');
	const Icon = item.Icon;

	return (
		<Frame.Rail.Item
			render={<Link to={item.path} activeOptions={{ exact: true }} />}
			active={isActive}
			aria-label={t(item.labelKey)}
			data-rail-item={item.id}
			// A finger has no tooltip: in the drawer each icon carries its name.
			className={inDrawer ? 'w-full justify-start gap-3 px-3' : undefined}
		>
			<Icon aria-hidden="true" />
			{inDrawer ? (
				<span className="min-w-0 truncate text-sm">{t(item.labelKey)}</span>
			) : null}
		</Frame.Rail.Item>
	);
};

type RailEntriesProps = {
	items: AppRouteMetadata[];
	activeRouteId: string | undefined;
	/** The member's permissions are in flight: a gated entry is a bone. */
	isResolvingPermissions: boolean;
	inDrawer: boolean;
};

const isWaitingForPermission = (
	item: AppRouteMetadata,
	isResolvingPermissions: boolean,
) => isResolvingPermissions && item.visibility === 'permission-gated';

const RailEntries = ({
	items,
	activeRouteId,
	isResolvingPermissions,
	inDrawer,
}: RailEntriesProps) =>
	items.map((item) =>
		isWaitingForPermission(item, isResolvingPermissions) ? (
			<Frame.Rail.Item.Skeleton key={item.id} />
		) : (
			<RailLink
				key={item.id}
				item={item}
				isActive={activeRouteId === item.id}
				inDrawer={inDrawer}
			/>
		),
	);

const SecondaryPanelNavItem = ({
	item,
	pathname,
	search,
}: {
	item: SecondaryPanelItem;
	pathname: string;
	search: AppShellSearch;
}) => {
	const { t } = useTranslation('common');
	const Icon = item.Icon;

	return (
		<Frame.Panel.Item
			render={
				<Link
					to={item.path}
					search={(prev: AppShellSearch) => ({
						...prev,
						...item.search,
						status: item.search?.status,
						cursor: undefined,
					})}
					activeOptions={{ exact: true }}
				/>
			}
			active={isSecondaryPanelItemActive(item, pathname, search)}
		>
			<Icon aria-hidden="true" />
			<span>{t(item.labelKey)}</span>
		</Frame.Panel.Item>
	);
};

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
}: {
	items: SecondaryPanelItem[];
	pathname: string;
	search: AppShellSearch;
}) =>
	items.map((item) => (
		<SecondaryPanelNavItem
			key={item.id}
			item={item}
			pathname={pathname}
			search={search}
		/>
	));

type SecondaryPanelProps = {
	title: string | null;
	sectionTitle: string | null;
	pageOwnsNav: boolean;
	items: SecondaryPanelItem[];
	pathname: string;
	search: AppShellSearch;
	/** The phone drawer holds the same panel without the page's slot: there is
	 * one slot in the document, and the section links stand in for the page. */
	inDrawer?: boolean;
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

const PagePanelSlot = () => <div id={PAGE_PANEL_ID} className="empty:hidden" />;

/** The panel of a page that brings its own: the page's panel repeats the
 * section links (with their real counters) and its filter groups, so no
 * section header stands above it. Until the page fills its slot (or if it
 * never does, on an error), the section links stand in for it. */
const PageOwnedPanelBody = ({
	sectionTitle,
	items,
	pathname,
	search,
	inDrawer,
}: Pick<
	SecondaryPanelProps,
	'sectionTitle' | 'items' | 'pathname' | 'search' | 'inDrawer'
>) => {
	const isPagePanelFilled = usePagePanelFilled();

	return (
		<>
			{inDrawer ? null : <PagePanelSlot />}
			{isPagePanelFilled && !inDrawer ? null : (
				<Frame.Panel.Group>
					<Frame.Panel.Title>{sectionTitle}</Frame.Panel.Title>
					<SecondaryPanelNav
						items={items}
						pathname={getPanelSectionPathname(pathname)}
						search={search}
					/>
				</Frame.Panel.Group>
			)}
		</>
	);
};

const SecondaryPanelBody = ({
	title,
	items,
	pathname,
	search,
	inDrawer,
}: Pick<
	SecondaryPanelProps,
	'title' | 'items' | 'pathname' | 'search' | 'inDrawer'
>) => (
	<>
		<Frame.Panel.Group>
			<Frame.Panel.Title>{title}</Frame.Panel.Title>
			<SecondaryPanelNav items={items} pathname={pathname} search={search} />
		</Frame.Panel.Group>
		{inDrawer ? null : <PagePanelSlot />}
	</>
);

const SecondaryPanel = ({ pageOwnsNav, ...body }: SecondaryPanelProps) => {
	const { t } = useTranslation('common');

	return (
		<Frame.Panel
			// #2291 M4: the panel is named after the page the user is on.
			aria-label={body.title ?? t('nav-secondary')}
			data-testid={body.inDrawer ? undefined : 'app-shell-secondary-panel'}
			className={
				body.inDrawer
					? 'w-full max-w-none overflow-visible border-e-0'
					: undefined
			}
		>
			{pageOwnsNav ? (
				<PageOwnedPanelBody {...body} />
			) : (
				<SecondaryPanelBody {...body} />
			)}
		</Frame.Panel>
	);
};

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

/** The trail of the page on screen: a pure function of the current matches
 * (i.e. of the URL), never of fetched data — every dynamic path param the
 * deepest match's route declares MUST resolve to a named entity crumb (#973),
 * and the crumb COUNT is final on the first frame regardless of whether any
 * entity name has loaded yet (see `EntityCrumb`). */
const useBreadcrumbTrail = () => {
	const matches = useMatches({
		select: (all): MatchForBreadcrumbs[] =>
			all.map((match) => ({
				pathname: match.pathname,
				params: match.params as Record<string, string>,
				staticData: match.staticData,
			})),
	});

	return deriveTrailCrumbs(matches);
};

const ShellBreadcrumbs = () => {
	const { t } = useTranslation('common');
	const { crumbs: breadcrumbs, params: breadcrumbParams } =
		useBreadcrumbTrail();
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

type ShellNavigationProps = {
	homePath: string;
	railItems: AppRouteMetadata[];
	activeRouteId: string | undefined;
	isResolvingPermissions: boolean;
	/** `null` on a page without a panel. */
	panel: SecondaryPanelProps | null;
	inDrawer?: boolean;
};

/** The rail and the panel, written once: the frame draws them from md, the
 * phone drawer holds the same. */
const ShellNavigation = ({
	homePath,
	railItems,
	activeRouteId,
	isResolvingPermissions,
	panel,
	inDrawer = false,
}: ShellNavigationProps) => {
	const { t } = useTranslation('common');

	const navigation = (
		<>
			<Frame.Rail
				aria-label={t('nav-rail-primary')}
				data-testid={inDrawer ? undefined : 'app-shell-rail'}
				// In the drawer the rail is a list of names above the panel.
				className={
					inDrawer
						? 'w-full items-stretch gap-1 overflow-visible border-e-0 border-b px-2'
						: undefined
				}
			>
				<Frame.Rail.Home
					render={<Link to={homePath} />}
					aria-label={t('nav-workspace-home')}
					className={cn('bg-transparent shadow-none', inDrawer && 'ms-1')}
				>
					<img src={logoSvg} alt="PublyApp" className="size-8" />
				</Frame.Rail.Home>
				<RailEntries
					items={railItems}
					activeRouteId={activeRouteId}
					isResolvingPermissions={isResolvingPermissions}
					inDrawer={inDrawer}
				/>
			</Frame.Rail>
			{panel ? <SecondaryPanel {...panel} inDrawer={inDrawer} /> : null}
		</>
	);

	if (!inDrawer) {
		return navigation;
	}

	// One column that scrolls as a whole, as wide as the panel and never wider
	// than the drawer leaves room for at 320 px.
	return (
		<div className="flex w-[247px] max-w-[calc(100vw-48px)] flex-col overflow-y-auto">
			{navigation}
		</div>
	);
};

/** On a detail page the menu button gives way to the back arrow: the menu
 * stays one tap away, on the right. */
const DetailMenuButton = ({
	expanded,
	onPress,
}: {
	expanded: boolean;
	onPress: () => void;
}) => {
	const { t } = useTranslation('common');

	return (
		<button
			type="button"
			aria-label={expanded ? t('nav-close-menu') : t('nav-open-menu')}
			aria-haspopup="dialog"
			aria-expanded={expanded}
			onClick={onPress}
			data-testid="app-shell-detail-menu"
			className="flex size-11 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-muted md:hidden"
		>
			<IconMenu2 aria-hidden="true" className="size-6" />
		</button>
	);
};

/** The phone's back arrow on a detail page, taking the menu button's place. */
const DetailBackArrow = () => {
	const { t } = useTranslation('common');
	const { crumbs } = useBreadcrumbTrail();
	const goBack = useBackToParent(deriveParentPath(crumbs));

	return (
		<span className="contents md:hidden">
			<PhoneTopBar.Back label={t('back')} onBack={goBack} />
		</span>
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
	const { open: panelOpen, toggle: togglePanel } = usePanelState();
	const [isMobileNavOpen, setIsMobileNavOpen] = useMobileNavDrawer(pathname);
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
	const params = useMatches({
		select: (matches) => matches.at(-1)?.params ?? {},
	});
	const isDetail = isDetailPage(pathname, params);
	useTrackVisitedPaths(pathname);
	const hasSecondaryPanel = secondaryItems.length >= 2;
	const navigation: ShellNavigationProps = {
		// The logo is the scope home: a tenant user must never land on a staff
		// destination (review #1131 round 2 — MAJOR). `/tenant` re-resolves the
		// workspace (or shows the picker), so it is the tenant scope's root.
		homePath: isTenantSurface ? '/tenant' : '/staff/dashboard',
		railItems,
		activeRouteId: activeRoute?.id,
		isResolvingPermissions,
		panel: hasSecondaryPanel
			? {
					title: secondaryPanelTitle,
					sectionTitle: activeRoute ? t(activeRoute.labelKey) : null,
					pageOwnsNav: pageOwnsSecondaryNav,
					items: secondaryItems,
					pathname,
					search,
				}
			: null,
	};
	const openMobileNav = () => setIsMobileNavOpen(true);

	return (
		<Frame
			panelOpen={panelOpen}
			data-testid="app-shell-shell"
			data-mode="authed"
			data-has-secondary-panel={hasSecondaryPanel ? 'true' : undefined}
			data-panel-open={hasSecondaryPanel && panelOpen ? 'true' : 'false'}
		>
			<ShellNavigation {...navigation} />
			<Frame.Body>
				<Frame.TopBar
					className="justify-between"
					data-testid="app-shell-topbar"
				>
					<PhoneTopBar.Menu
						label={isMobileNavOpen ? t('nav-close-menu') : t('nav-open-menu')}
						expanded={isMobileNavOpen}
						onPress={openMobileNav}
					/>
					{isDetail ? <DetailBackArrow /> : null}
					<div className="flex min-w-0 items-center gap-3">
						{hasSecondaryPanel ? (
							<>
								<Frame.PanelToggle
									aria-label={t('navigation-panel')}
									onClick={togglePanel}
									className="text-muted-foreground"
									data-testid="app-shell-sidebar-toggle"
								/>
								<div className="app-shell-topbar-separator max-md:hidden" />
							</>
						) : null}
						<ShellBreadcrumbs />
					</div>
					<div className="flex shrink-0 items-center gap-2">
						{isDetail ? (
							<DetailMenuButton
								expanded={isMobileNavOpen}
								onPress={openMobileNav}
							/>
						) : null}
						<ThemeToggle className="app-shell-topbar-action-btn" />
						<div className="app-shell-topbar-separator" />
						<AppShellUserMenu />
					</div>
				</Frame.TopBar>
				<TenantSurfaceBanners enabled={isTenantSurface} />
				<Frame.Main
					className="app-shell-main"
					data-scroll-restoration-id={SHELL_SCROLL_ID}
				>
					{children}
				</Frame.Main>
			</Frame.Body>
			<Frame.Drawer
				open={isMobileNavOpen}
				onOpenChange={setIsMobileNavOpen}
				aria-label={t('nav-mobile-drawer-title')}
				closeLabel={t('close')}
				edgeSwipe={!isDetail}
			>
				<ShellNavigation {...navigation} inDrawer />
			</Frame.Drawer>
		</Frame>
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
