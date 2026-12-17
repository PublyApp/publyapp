import { Link, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import { useDisabledProviders } from '~/lib/query/provider-capabilities';
import {
	type SocialAccountRow,
	toSocialAccountRows,
	useSocialAccountsQuery,
} from '~/lib/query/social-accounts';

const INTEGRATIONS_PATH = '/tenant/settings/integrations';

// Literal keys, so the i18n coverage guard sees every one. A mix of kinds gets
// a neutral wording: each row of the Integrations page offers its own action.
const WORDING = {
	reconnect: {
		single: 'banner-needs-reconnect-single',
		plural: 'banner-needs-reconnect-plural',
	},
	resync: {
		single: 'banner-needs-resync-single',
		plural: 'banner-needs-resync-plural',
	},
	attention: {
		single: 'banner-needs-attention-plural',
		plural: 'banner-needs-attention-plural',
	},
} as const;

type BannerKind = keyof typeof WORDING;

const kindOf = (rows: SocialAccountRow[]): BannerKind => {
	const imported = rows.filter((row) => row.deliveryRoute === 'aggregator');
	if (imported.length === 0) {
		return 'reconnect';
	}
	return imported.length === rows.length ? 'resync' : 'attention';
};

const actionLabel = (kind: BannerKind, t: (key: string) => string): string => {
	switch (kind) {
		case 'resync':
			return t('aggregator-resync');
		case 'attention':
			return t('aggregator-view-accounts');
		case 'reconnect':
			return t('reconnect');
	}
};

const BannerAction = ({ manage, label }: { manage: boolean; label: string }) =>
	manage ? (
		<Button render={<Link to={INTEGRATIONS_PATH} />}>{label}</Button>
	) : (
		<Link to={INTEGRATIONS_PATH}>{label}</Link>
	);

/** Spec §3 workspace banner: persistent while any account is
 * `needs_reconnect`; names the account(s); the Reconnect button renders ONLY
 * for holders of `tenant.socialaccounts.manage` — everyone else gets the
 * message plus a link to the Integrations page. */
export const NeedsReconnectBanner = ({ tenantId }: { tenantId: string }) => {
	const { t } = useTranslation('settings');
	// On Integrations itself the link would lead nowhere: the page's own rows act.
	const onIntegrations =
		useLocation({ select: (l) => l.pathname }) === INTEGRATIONS_PATH;
	// preload-exempt: app-shell widget on a resolved workspace tenant; the layout has no loader and Integrations declares the same factory
	const accountsQuery = useSocialAccountsQuery({ tenantId });
	// preload-exempt: session-stable permission gate (staleTime Infinity), fetched once per workspace tenant
	const canManage = usePermissions().can(
		TENANT_PERMISSION.socialAccountsManage,
	);
	// preload-exempt: app-shell widget on a resolved workspace tenant; static operator flag, fail-open until answered, Integrations preloads the same factory
	const disabledProviders = useDisabledProviders(tenantId);

	return (
		<QueryDisplay query={accountsQuery} variant="discreet">
			{({ data }) => {
				const stalled = toSocialAccountRows(data).filter(
					(row) =>
						row.statusWire === 'needs_reconnect' &&
						!disabledProviders.has(row.provider),
				);

				if (stalled.length === 0) {
					return null;
				}

				// Text and button follow what can be done on each kind of account.
				const kind = kindOf(stalled);
				const handles = stalled.map((row) => row.displayHandle).join(', ');

				return (
					<div
						data-testid="needs-reconnect-banner"
						role="status"
						className="flex items-center justify-between gap-4 border-b border-(--publy-alert-warning-border) bg-(--publy-alert-warning-bg) px-4 py-2 text-(--publy-alert-warning-text)"
					>
						<p>
							{stalled.length === 1
								? t(WORDING[kind].single, { handle: handles })
								: t(WORDING[kind].plural, {
										count: stalled.length,
										handle: handles,
									})}
						</p>
						{onIntegrations ? null : (
							<BannerAction manage={canManage} label={actionLabel(kind, t)} />
						)}
					</div>
				);
			}}
		</QueryDisplay>
	);
};
