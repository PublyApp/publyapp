import {
	IconApi,
	IconEye,
	IconGridDots,
	IconPlugOff,
	IconRefresh,
} from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { QueryDisplayQuery } from '~/components/query-display';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTable } from '~/components/table/data-table';
import { DataTableRowActions } from '~/components/table/row-actions';
import { Badge } from '~/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { StateSurface } from '~/components/ui/state-surface';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import {
	providerHasVisibility,
	reconnectFlowOf,
} from '~/lib/providers/provider-descriptors';
import {
	type AggregatorRow,
	aggregatorsQueryOptions,
} from '~/lib/query/aggregators';
import type { FediverseProvider } from '~/lib/query/mastodon-connect';
import {
	needsReconnectAccountsQueryOptions,
	toNeedsReconnectAccounts,
	useNeedsReconnectAccountsQuery,
} from '~/lib/query/needs-reconnect-accounts';
import {
	providerCapabilitiesQueryOptions,
	useDisabledProviders,
} from '~/lib/query/provider-capabilities';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	socialAccountsQueryOptions,
	toSocialAccountRows,
	useSocialAccountsQuery,
	type SocialAccountRow,
	type SocialVisibility,
} from '~/lib/query/social-accounts';
import {
	tenantProjectsApi,
	useTenantProjectsQuery,
} from '~/lib/query/tenant-projects';
import {
	resolveWorkspaceTenantIdFromCache,
	tenantsForPickerQueryOptions,
	useResolvedWorkspaceTenantId,
} from '~/lib/query/tenants-for-picker';
import { formatDateTime } from '~/utils/format-time';

import { WorkspacePageHeader, ReadOnlyBadge } from '../_workspace-page-parts';
import { AggregatorByKind } from './_aggregator-delivery';
import { AggregatorImportDrawer } from './_aggregator-import-drawer';
import { BlueskyConnectDrawer } from './_bluesky-connect-drawer';
import { DisconnectDialog } from './_disconnect-dialog';
import { DiscordConnectDrawer } from './_discord-connect-drawer';
import { ConnectButtons } from './_integrations-connect-buttons';
import { IntegrationsReconnectBanner } from './_integrations-reconnect-banner';
import { IntegrationsStatusPill } from './_integrations-status-pill';
import { IntegrationsVisibleIn } from './_integrations-visible-in';
import { withPublishingServicesCard } from './_integrations-with-publishing-services';
import { MastodonConnectDrawer } from './_mastodon-connect-drawer';
import { providerLabel } from './_provider-label';
import { ReconnectMismatchDialog } from './_reconnect-mismatch-dialog';
import {
	type ReconnectMismatch,
	useMastodonCallback,
	validateMastodonCallbackSearch,
} from './_use-mastodon-callback';
import { VisibilityDrawer } from './_visibility-drawer';

// The C2 list endpoint carries no sort/search contract yet: the table renders
// the full list in one shot with client-side chrome only. Sort stays pinned;
// size is the parity-contract default.
const DEFAULT_SORT = { id: 'handle', order: 'asc' as const };
const DEFAULT_SIZE = 100;

const visibilityLabelKey = (visibility: SocialVisibility): string => {
	switch (visibility) {
		case 'unlisted':
			return 'visibility-unlisted';
		case 'private':
			return 'visibility-private';
		default:
			return 'visibility-public';
	}
};

type IntegrationsColumnContext = {
	t: (key: string, options?: Record<string, unknown>) => string;
	locale: string;
	canManage: boolean;
	disabledProviders: ReadonlySet<string>;
	query: ReturnType<typeof useTenantProjectsQuery>;
	tenantId: string;
	onReconnect: (account: SocialAccountRow) => void;
	onReSync: (aggregator: AggregatorRow) => void;
	onVisibility: (account: SocialAccountRow) => void;
	onDisconnect: (account: SocialAccountRow) => void;
};

/** Aggregated rows re-sync through their aggregator, never through the native
 * app-password drawers. The aggregator name comes from GET /aggregators; until
 * it is known the action is not offered rather than guessing one. */
const reconnectAction = (
	row: SocialAccountRow,
	tenantId: string,
	onReconnect: (account: SocialAccountRow) => void,
	onReSync: (aggregator: AggregatorRow) => void,
	t: IntegrationsColumnContext['t'],
) => {
	if (row.deliveryRoute === 'aggregator') {
		if (row.aggregatorKind === null) {
			return null;
		}

		return (
			<AggregatorByKind tenantId={tenantId} kind={row.aggregatorKind}>
				{(aggregator) => (
					<DropdownMenuItem onClick={() => onReSync(aggregator)}>
						<IconRefresh />
						{t('aggregator-resync', { name: aggregator.displayName })}
					</DropdownMenuItem>
				)}
			</AggregatorByKind>
		);
	}

	return (
		<DropdownMenuItem onClick={() => onReconnect(row)}>
			<IconRefresh />
			{t('reconnect')}
		</DropdownMenuItem>
	);
};

const buildColumns = (
	context: IntegrationsColumnContext,
): ColumnDef<SocialAccountRow>[] => {
	const {
		t,
		locale,
		canManage,
		disabledProviders,
		query,
		tenantId,
		onReconnect,
		onReSync,
		onVisibility,
		onDisconnect,
	} = context;

	const columns: ColumnDef<SocialAccountRow>[] = [
		{
			id: 'handle',
			header: t('col-handle'),
			accessorKey: 'displayHandle',
			enableSorting: false,
			meta: { width: '190px' },
			cell: ({ getValue }) => {
				const handle = getValue<string>();
				return (
					<span className="block truncate font-normal" title={handle}>
						{handle}
					</span>
				);
			},
		},
		{
			id: 'provider',
			header: t('col-provider'),
			enableSorting: false,
			meta: { width: '150px' },
			cell: ({ row }) => (
				<span className="flex flex-col items-start gap-1">
					<span>{providerLabel(row.original.provider, t)}</span>
					{row.original.deliveryRoute === 'aggregator' &&
					row.original.aggregatorKind ? (
						<AggregatorByKind
							tenantId={tenantId}
							kind={row.original.aggregatorKind}
						>
							{(aggregator) => (
								<Badge variant="secondary">
									{t('via-aggregator', { name: aggregator.displayName })}
								</Badge>
							)}
						</AggregatorByKind>
					) : null}
				</span>
			),
		},
		{
			id: 'status',
			header: t('common:status'),
			enableSorting: false,
			meta: { width: '140px' },
			cell: ({ row }) => <IntegrationsStatusPill row={row.original} />,
		},
		{
			id: 'visibility',
			header: t('col-visibility'),
			enableSorting: false,
			meta: { width: '150px', hideBelow: 1024 },
			cell: ({ row }) =>
				providerHasVisibility(row.original.provider) ? (
					<span>{t(visibilityLabelKey(row.original.defaultVisibility))}</span>
				) : (
					<span aria-hidden="true">—</span>
				),
		},
		{
			id: 'last-success',
			header: t('col-last-success'),
			enableSorting: false,
			meta: { width: '180px', hideBelow: 768 },
			cell: ({ row }) =>
				row.original.lastSuccessAt === null ? (
					<span>{t('last-success-never')}</span>
				) : (
					<span>{formatDateTime(row.original.lastSuccessAt, locale)}</span>
				),
		},
		{
			id: 'visible-in',
			header: t('col-visible-in'),
			enableSorting: false,
			meta: { hideBelow: 1024 },
			cell: ({ row }) => (
				<IntegrationsVisibleIn
					projectIds={row.original.projectIds}
					query={query}
				/>
			),
		},
	];

	// Spec §1 decision 5: visibility of ACTIONS follows the manage
	// permission, not the screen's view permission.
	if (canManage) {
		columns.push({
			id: 'actions',
			// Visually chromeless; the columnheader still needs an accessible
			// name (axe empty-table-header, parity contract).
			header: () => <span className="sr-only">{t('common:actions')}</span>,
			enableSorting: false,
			meta: { width: '40px', align: 'center' },
			cell: ({ row }) => (
				<DataTableRowActions
					ariaLabel={t('common:actions-for', {
						name: row.original.displayHandle,
					})}
					testId={`social-account-actions-${row.original.id}`}
				>
					{disabledProviders.has(row.original.provider)
						? null
						: reconnectAction(row.original, tenantId, onReconnect, onReSync, t)}
					{providerHasVisibility(row.original.provider) ? (
						<DropdownMenuItem onClick={() => onVisibility(row.original)}>
							<IconEye />
							{t('visibility-action')}
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem
						variant="destructive"
						onClick={() => onDisconnect(row.original)}
					>
						<IconPlugOff />
						{t('disconnect')}
					</DropdownMenuItem>
				</DataTableRowActions>
			),
		});
	}

	return columns;
};

type DrawerUiState = {
	connectOpen: boolean;
	mastodonOpen: boolean;
	pixelfedOpen: boolean;
	discordOpen: boolean;
	/** Non-null while the reconnect drawer targets a specific row. */
	reconnectAccount: SocialAccountRow | null;
	disconnectAccount: SocialAccountRow | null;
	/** Non-null while the default-visibility drawer targets a row (#2186). */
	visibilityAccount: SocialAccountRow | null;
	/** The aggregator kind whose account listing is open, else null. The row is
	 * resolved through `AggregatorByKind`, so no name is invented before it
	 * resolves. */
	importAggregatorKind: string | null;
};

const IDLE_DRAWER_UI: DrawerUiState = {
	connectOpen: false,
	mastodonOpen: false,
	pixelfedOpen: false,
	discordOpen: false,
	reconnectAccount: null,
	disconnectAccount: null,
	visibilityAccount: null,
	importAggregatorKind: null,
};

/** Which fediverse network the shared drawer targets: the reconnecting row's
 * network, else the connect button that opened it, else none. */
const fediverseProviderOf = (
	ui: DrawerUiState,
	reconnectProvider: string | undefined,
): FediverseProvider | null => {
	if (
		reconnectProvider !== undefined &&
		reconnectFlowOf(reconnectProvider) === 'fediverse'
	) {
		return reconnectProvider as FediverseProvider;
	}
	if (ui.pixelfedOpen) {
		return 'pixelfed';
	}
	return ui.mastodonOpen ? 'mastodon' : null;
};

/** ConfirmDialog requires a non-null account even when closed; this inert
 * placeholder is only mounted while `isOpen` is false. */
const PLACEHOLDER_ACCOUNT: SocialAccountRow = {
	id: '',
	provider: 'bluesky',
	displayHandle: '',
	statusWire: 'active',
	tone: 'success',
	statusLabelKey: 'settings:status-active',
	lastSuccessAt: null,
	projectIds: [],
	defaultVisibility: 'public',
	deliveryRoute: 'native',
	aggregatorKind: null,
	credentialType: 'unknown',
};

type IntegrationsDrawersProps = {
	tenantId: string;
	ui: DrawerUiState;
	onClose: () => void;
	reconnectMismatch: ReconnectMismatch | null;
	dismissMismatch: () => void;
};

/** The drawer stack, mounted only once a workspace tenant resolved. */
const IntegrationsDrawers = ({
	tenantId,
	ui,
	onClose,
	reconnectMismatch,
	dismissMismatch,
}: IntegrationsDrawersProps) => {
	const reconnectAccount = ui.reconnectAccount;
	// An aggregated account recovers through its aggregator, never through a
	// native app-password/webhook drawer: only a native row may open these.
	const nativeReconnect =
		reconnectAccount?.deliveryRoute === 'native' ? reconnectAccount : null;
	const fediverseProvider = fediverseProviderOf(ui, nativeReconnect?.provider);
	const reconnectFlow = nativeReconnect
		? reconnectFlowOf(nativeReconnect.provider)
		: null;
	const isDiscordReconnect = reconnectFlow === 'discord';
	const isFediverseReconnect =
		nativeReconnect !== null && fediverseProvider !== null;
	const isBlueskyReconnect = reconnectFlow === 'bluesky';
	const closeWhenClosed = (open: boolean) => {
		if (!open) {
			onClose();
		}
	};

	return (
		<>
			<MastodonConnectDrawer
				open={fediverseProvider !== null}
				onOpenChange={closeWhenClosed}
				tenantId={tenantId}
				account={
					isFediverseReconnect ? (nativeReconnect ?? undefined) : undefined
				}
				provider={fediverseProvider ?? 'mastodon'}
			/>
			<DiscordConnectDrawer
				open={ui.discordOpen || isDiscordReconnect}
				onOpenChange={closeWhenClosed}
				tenantId={tenantId}
				account={
					isDiscordReconnect ? (nativeReconnect ?? undefined) : undefined
				}
			/>
			<BlueskyConnectDrawer
				mode={nativeReconnect ? 'reconnect' : 'connect'}
				open={ui.connectOpen || isBlueskyReconnect}
				onOpenChange={closeWhenClosed}
				tenantId={tenantId}
				account={nativeReconnect ?? undefined}
			/>
			<VisibilityDrawer
				account={ui.visibilityAccount}
				tenantId={tenantId}
				onOpenChange={closeWhenClosed}
			/>
			{ui.importAggregatorKind === null ? null : (
				<AggregatorByKind tenantId={tenantId} kind={ui.importAggregatorKind}>
					{(aggregator) => (
						<AggregatorImportDrawer
							aggregator={aggregator}
							tenantId={tenantId}
							onOpenChange={closeWhenClosed}
						/>
					)}
				</AggregatorByKind>
			)}
			<ReconnectMismatchDialog
				mismatch={reconnectMismatch}
				tenantId={tenantId}
				onClose={dismissMismatch}
			/>
			<DisconnectDialog
				account={ui.disconnectAccount ?? PLACEHOLDER_ACCOUNT}
				isOpen={ui.disconnectAccount !== null}
				onOpenChange={closeWhenClosed}
				tenantId={tenantId}
			/>
		</>
	);
};

/**
 * Org integrations: the C3 connected-accounts surface (list, connect/
 * reconnect/disconnect actions gated by `tenant.socialaccounts.manage`)
 * carrying the C4 needs-reconnect banner above the connected card, plus the
 * remaining read-only placeholder cards. The C4 banner's Reconnect action
 * opens the real reconnect drawer here; the manage gate is the same real
 * permission check C4's handover note reserved for this lane.
 */
/** The page's queries (the manage gate is `preload-exempt`). The page reads the
 * social-accounts and projects keys with `tenantId ?? ''`; the loader only runs
 * once a tenant resolved. */
const tenantIntegrationsQueries = ({ tenantId }: { tenantId: string }) => ({
	needsReconnect: {
		options: needsReconnectAccountsQueryOptions,
		variables: { tenantId },
	},
	socialAccounts: {
		options: socialAccountsQueryOptions,
		variables: { tenantId },
	},
	projects: { options: tenantProjectsApi.list, variables: { tenantId } },
	capabilities: {
		options: providerCapabilitiesQueryOptions,
		variables: { tenantId },
	},
	picker: { options: tenantsForPickerQueryOptions, variables: {} },
	aggregators: { options: aggregatorsQueryOptions, variables: { tenantId } },
});

const TenantSettingsIntegrationsPage = () => {
	const { t, i18n } = useTranslation(['settings', 'common']);
	// preload-exempt: session-stable permission gate mounted by the app shell, fetched once per workspace tenant
	const canManage = usePermissions().can(
		TENANT_PERMISSION.socialAccountsManage,
	);
	const tenantId = useResolvedWorkspaceTenantId();
	const queries = tenantIntegrationsQueries({ tenantId: tenantId ?? '' });
	const socialAccountsQuery = useSocialAccountsQuery(
		queries.socialAccounts.variables,
	);
	const projectsQuery = useTenantProjectsQuery(queries.projects.variables);
	const needsReconnectQuery = useNeedsReconnectAccountsQuery(tenantId);
	// Providers the operator switched off (#2184): nothing is hidden until the
	// answer is known, the endpoints still refuse a disabled provider.
	const disabledProviders = useDisabledProviders(tenantId);
	// A disabled provider cannot be reconnected: no banner entry for it (#2184).
	const needsReconnectAccounts = toNeedsReconnectAccounts(
		needsReconnectQuery.data,
	).filter((account) => !disabledProviders.has(account.provider));

	const rows = toSocialAccountRows(socialAccountsQuery.data);
	const [drawerUi, setDrawerUi] = useState<DrawerUiState>(IDLE_DRAWER_UI);
	const columns = useMemo(
		() =>
			buildColumns({
				t,
				locale: i18n.resolvedLanguage ?? 'en',
				canManage,
				disabledProviders,
				query: projectsQuery,
				tenantId: tenantId ?? '',
				onReconnect: (account) =>
					setDrawerUi({ ...IDLE_DRAWER_UI, reconnectAccount: account }),
				onReSync: (aggregator) =>
					setDrawerUi({
						...IDLE_DRAWER_UI,
						importAggregatorKind: aggregator.kind,
					}),
				onVisibility: (account) =>
					setDrawerUi({ ...IDLE_DRAWER_UI, visibilityAccount: account }),
				onDisconnect: (account) =>
					setDrawerUi({ ...IDLE_DRAWER_UI, disconnectAccount: account }),
			}),
		[
			t,
			i18n.resolvedLanguage,
			canManage,
			disabledProviders,
			projectsQuery,
			tenantId,
		],
	);

	const isListLoadedAndEmpty =
		socialAccountsQuery.data !== undefined && rows.length === 0;

	// The workspace tenant resolves before the accounts query can start; the
	// table must stay on its skeleton until then (the old `queryState` did).
	// Read the flag once: `QueryDisplay` owns the branch, so this is the only
	// conditional read of it.
	const accountsPending = socialAccountsQuery.isPending;
	const socialAccountsTableQuery: QueryDisplayQuery = {
		...socialAccountsQuery,
		isPending: tenantId === null || accountsPending,
	};

	const closeDrawerUi = () => setDrawerUi(IDLE_DRAWER_UI);

	// The instance sends the browser back here with `code` and `state` (#2174).
	const {
		denied: mastodonDenied,
		mismatch: reconnectMismatch,
		dismissMismatch,
	} = useMastodonCallback(tenantId);

	return (
		<div className="space-y-5" data-testid="tenant-settings-integrations-page">
			<WorkspacePageHeader titleKey="integrations" />

			{canManage ? (
				<ConnectButtons
					disabledProviders={disabledProviders}
					disabled={tenantId === null}
					onOpen={(key) => setDrawerUi({ ...IDLE_DRAWER_UI, [key]: true })}
				/>
			) : null}

			{mastodonDenied ? (
				<p
					role="alert"
					className="text-destructive text-sm"
					data-testid="mastodon-authorization-denied"
				>
					{t('mastodon-authorization-denied')}
				</p>
			) : null}

			<IntegrationsReconnectBanner
				query={needsReconnectQuery}
				accounts={needsReconnectAccounts}
				rows={rows}
				hasManagePermission={canManage}
				onImport={(kind) =>
					setDrawerUi({ ...IDLE_DRAWER_UI, importAggregatorKind: kind })
				}
				onReconnect={(account) =>
					setDrawerUi({ ...IDLE_DRAWER_UI, reconnectAccount: account })
				}
			/>

			<Card>
				<CardHeader>
					<CardTitle>{t('common:connected')}</CardTitle>
					<ReadOnlyBadge />
				</CardHeader>
				<CardContent>
					{isListLoadedAndEmpty ? (
						<StateSurface
							title={t('integrations-empty-title')}
							description={t('integrations-empty-description')}
							testId="tenant-settings-connected-integrations-empty"
						/>
					) : (
						<DataTable
							testId="tenant-settings-social-accounts-table"
							ariaLabel={t('integrations-list-title')}
							columns={columns}
							rows={rows}
							query={socialAccountsTableQuery}
							hasActiveSearch={false}
							pagination={{
								pageIndex: 0,
								hasPreviousPage: false,
								hasNextPage: false,
								isPaginationPending: false,
								onNextPage: () => {},
								onPreviousPage: () => {},
							}}
							sort={DEFAULT_SORT}
							onSortChange={() => {}}
							size={DEFAULT_SIZE}
							onSizeChange={() => {}}
							errorTitle={t('integrations-load-failed')}
						/>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>{t('common:available-integrations')}</CardTitle>
					<ReadOnlyBadge />
				</CardHeader>
				<CardContent>
					<StateSurface
						icon={IconGridDots}
						title={t('available-integrations-coming-later-title')}
						description={t('available-integrations-coming-later-description')}
						testId="tenant-settings-available-integrations-empty"
					/>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>{t('common:api-access')}</CardTitle>
					<ReadOnlyBadge />
				</CardHeader>
				<CardContent>
					<StateSurface
						icon={IconApi}
						title={t('api-access-coming-later-title')}
						description={t('api-access-coming-later-description')}
						testId="tenant-settings-api-access-empty"
					/>
				</CardContent>
			</Card>

			{tenantId === null ? null : (
				<IntegrationsDrawers
					tenantId={tenantId}
					ui={drawerUi}
					onClose={closeDrawerUi}
					reconnectMismatch={reconnectMismatch}
					dismissMismatch={dismissMismatch}
				/>
			)}
		</div>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/tenant/settings/integrations',
)({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'settings', to: '/tenant/settings' },
			{ kind: 'label', labelKey: 'integrations' },
		],
		i18nNamespaces: ['settings', 'social-accounts'],
	},
	validateSearch: validateMastodonCallbackSearch,
	loader: ({ context }) => {
		const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
		if (tenantId === null) {
			return;
		}
		preloadRouteQueries(
			context.queryClient,
			tenantIntegrationsQueries({ tenantId }),
		);
	},
	component: withPublishingServicesCard(TenantSettingsIntegrationsPage),
});
