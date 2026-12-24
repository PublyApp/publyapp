import { createUntypedString } from '@microsoft/kiota-abstractions';
import {
	type QueryClient,
	skipToken,
	useQueryClient,
} from '@tanstack/react-query';
import { router } from 'react-query-kit';

import { tenant } from './kit';
import { needsReconnectAccountsApi } from './needs-reconnect-accounts';

/** Wire statuses come from C2's `SocialAccountWire.FormatStatus`:
 * `active | needs_reconnect | revoked`. Tones follow Epic C §3 exactly —
 * green active, orange needs reconnect, GREY revoked. Deliberately NOT the
 * invitation tone map (`tenantInvitationStatusTone`): it maps `revoked` →
 * danger(red), which the spec overrides for this screen (revocation is a
 * state, not an error). */
type SocialAccountStatusWire = 'active' | 'needs_reconnect' | 'revoked';

const TONES = {
	active: 'success',
	needs_reconnect: 'warning',
	revoked: 'neutral',
} satisfies Record<SocialAccountStatusWire, 'success' | 'warning' | 'neutral'>;

// Explicit `settings:` namespace prefix — the key-coverage guard attributes
// bare literals to `common` when the module has no useTranslation() call.
const LABEL_KEYS = {
	active: 'settings:status-active',
	needs_reconnect: 'settings:status-needs-reconnect',
	revoked: 'settings:status-revoked',
} satisfies Record<SocialAccountStatusWire, string>;

/** A page the aggregator lists but cannot post to is not « to reconnect ». */
const CANNOT_POST_LABEL_KEY = 'settings:status-cannot-post';

/** Who sees the posts published to a Mastodon / Pixelfed account (#2186). The
 * wire words are the Mastodon API's own. */
export const SOCIAL_VISIBILITIES = ['public', 'unlisted', 'private'] as const;
export type SocialVisibility = (typeof SOCIAL_VISIBILITIES)[number];

const toVisibility = (value: string | null | undefined): SocialVisibility =>
	SOCIAL_VISIBILITIES.find((visibility) => visibility === value) ?? 'public';

export type SocialAccountRow = {
	id: string;
	provider: string;
	displayHandle: string;
	statusWire: SocialAccountStatusWire;
	tone: 'success' | 'warning' | 'neutral';
	statusLabelKey: string;
	lastSuccessAt: Date | null;
	projectIds: string[];
	defaultVisibility: SocialVisibility;
	/** native | aggregator: how we reach the platform account (#2343). */
	deliveryRoute: 'native' | 'aggregator';
	/** The aggregator wire kind for an imported account, else null. */
	aggregatorKind: string | null;
	/** The aggregator's id for an imported account: what a re-sync sends back. */
	aggregatorAccountId: string | null;
	/** The sanitised cause of the last failure, shown for a broken imported account. */
	lastError: string | null;
	/** Stable code of a cause the API wrote itself (`aggregator_*`), else null. */
	failureReason: string | null;
};

/** Only an imported account whose delivery broke needs the re-sync way out. */
export const isBrokenAggregated = (row: SocialAccountRow): boolean =>
	row.deliveryRoute === 'aggregator' && row.statusWire === 'needs_reconnect';

/**
 * Wide read-side view of GET /social-accounts on C2: the wrapper is
 * `CursorPaginatedResult<SocialAccountListItem>` serialising as
 * `{ data, nextCursor }` — NOT a bare array, NOT `{ value: [...] }`.
 * Item members per resolved A1. Declared wide (optional + nullable, dates as
 * `string | Date`) instead of aliasing the generated models so callers can
 * hand raw query results OR test fixtures here without casts; every field is
 * normalised defensively below.
 */
type SocialAccountWireItem = {
	id?: string | null;
	provider?: string | null;
	externalAccountId?: string | null;
	displayHandle?: string | null;
	status?: string | null;
	lastSuccessAt?: string | Date | null;
	lastError?: string | null;
	failureReason?: string | null;
	projectIds?: string[] | null;
	defaultVisibility?: string | null;
	deliveryRoute?: string | null;
	aggregatorKind?: string | null;
};

export type SocialAccountsWireResponse = {
	data?: SocialAccountWireItem[] | null;
	nextCursor?: string | null;
};

const toWireStatus = (
	status: string | null | undefined,
): SocialAccountStatusWire =>
	status === 'needs_reconnect' || status === 'revoked' ? status : 'active';

const toDate = (value: string | Date | null | undefined): Date | null => {
	if (!value) {
		return null;
	}

	const parsed = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(parsed.valueOf())) {
		return null;
	}
	return parsed;
};

const toNonEmptyString = (value: string | null | undefined): string =>
	typeof value === 'string' && value.length > 0 ? value : '';

/** « To reconnect » is wrong advice for a page the aggregator will not post to. */
const statusLabelKeyOf = (
	statusWire: SocialAccountStatusWire,
	failureReason: string | null | undefined,
): string =>
	statusWire === 'needs_reconnect' && failureReason === 'aggregator_cannot_post'
		? CANNOT_POST_LABEL_KEY
		: LABEL_KEYS[statusWire];

const toProjectIds = (projectIds: string[] | null | undefined): string[] =>
	Array.isArray(projectIds)
		? projectIds.filter(
				(id): id is string => typeof id === 'string' && id.length > 0,
			)
		: [];

export const toSocialAccountRows = (
	response: SocialAccountsWireResponse | null | undefined,
): SocialAccountRow[] => {
	if (!response?.data) {
		return [];
	}

	const rows: SocialAccountRow[] = [];

	for (const item of response.data) {
		const statusWire = toWireStatus(item.status);
		rows.push({
			id: toNonEmptyString(item.id),
			provider: toNonEmptyString(item.provider),
			displayHandle: toNonEmptyString(item.displayHandle),
			statusWire,
			tone: TONES[statusWire],
			statusLabelKey: statusLabelKeyOf(statusWire, item.failureReason),
			lastSuccessAt: toDate(item.lastSuccessAt),
			projectIds: toProjectIds(item.projectIds),
			defaultVisibility: toVisibility(item.defaultVisibility),
			deliveryRoute:
				item.deliveryRoute === 'aggregator' ? 'aggregator' : 'native',
			aggregatorKind: toNonEmptyString(item.aggregatorKind) || null,
			// An imported row's external id IS the aggregator's account id.
			aggregatorAccountId:
				item.deliveryRoute === 'aggregator'
					? toNonEmptyString(item.externalAccountId) || null
					: null,
			lastError: toNonEmptyString(item.lastError) || null,
			failureReason: toNonEmptyString(item.failureReason) || null,
		});
	}

	return rows;
};

/** Discord has no OAuth: the pasted webhook URL is verified and stored by the
 * API in one call. The URL is a secret; it only ever lives in the form state. */
type ConnectDiscordWebhookInput = {
	tenantId: string;
	webhookUrl: string;
	/** Set when reconnecting: that account takes the pasted webhook. */
	socialAccountId?: string;
};

export type ConnectSocialAccountInput = {
	tenantId: string;
	identifier: string;
	appPassword: string;
};

type ReconnectSocialAccountInput = {
	tenantId: string;
	socialAccountId: string;
	appPassword: string;
};

type SetSocialVisibilityInput = {
	tenantId: string;
	socialAccountId: string;
	visibility: SocialVisibility;
};

type DisconnectSocialAccountInput = {
	tenantId: string;
	socialAccountId: string;
};

/**
 * The `tenant-social-accounts` family (#2766): the connected accounts and the
 * connect / reconnect / visibility / disconnect mutations, each reading through
 * the client of the tenant the variables name.
 */
export const socialAccountsApi = router(['tenant', 'tenant-social-accounts'], {
	list: tenant.query<SocialAccountsWireResponse, { tenantId: string }>({
		resource: 'social accounts',
		fetch: (client) => client.socialAccounts.get(),
	}),
	connectDiscordWebhook: tenant.mutation<void, ConnectDiscordWebhookInput>({
		run: async (client, { webhookUrl, socialAccountId }) => {
			await client.socialAccounts.discordWebhook.post({
				webhookUrl: createUntypedString(webhookUrl),
				socialAccountId:
					socialAccountId === undefined
						? undefined
						: createUntypedString(socialAccountId),
			});
		},
		meta: {
			successMessage: 'social-account-discord-webhook-connected',
			validationHandledByForm: true,
		},
	}),
	connect: tenant.mutation<void, ConnectSocialAccountInput>({
		run: async (client, { identifier, appPassword }) => {
			// C2's ConnectSocialAccountBody carries ONLY identifier +
			// appPassword; the attachment step goes through the PUT projects
			// endpoint afterwards.
			await client.socialAccounts.connect.post({
				identifier: createUntypedString(identifier),
				appPassword: createUntypedString(appPassword),
			});
		},
		meta: {
			successMessage: 'social-account-connected',
			validationHandledByForm: true,
		},
	}),
	reconnect: tenant.mutation<void, ReconnectSocialAccountInput>({
		run: async (client, { socialAccountId, appPassword }) => {
			await client.socialAccounts
				.bySocialAccountId(socialAccountId)
				.reconnect.post({
					appPassword: createUntypedString(appPassword),
				});
		},
		meta: {
			successMessage: 'social-account-reconnected',
			validationHandledByForm: true,
		},
	}),
	/** Default visibility of a Mastodon / Pixelfed account: every post published
	 * to it from now on is sent with it (#2186). */
	setVisibility: tenant.mutation<void, SetSocialVisibilityInput>({
		run: async (client, { socialAccountId, visibility }) => {
			await client.socialAccounts
				.bySocialAccountId(socialAccountId)
				.visibility.put({ visibility: createUntypedString(visibility) });
		},
		meta: {
			successMessage: 'social-account-visibility-updated',
			validationHandledByForm: true,
		},
	}),
	disconnect: tenant.mutation<void, DisconnectSocialAccountInput>({
		run: async (client, { socialAccountId }) => {
			await client.socialAccounts
				.bySocialAccountId(socialAccountId)
				.disconnect.post();
		},
		// C2's SHIPPED key — disconnect adds NO new i18n entry (plan Task 1).
		meta: { successMessage: 'social-account-disconnected-success' },
	}),
});

export const useSocialAccountsQuery = (
	variables: { tenantId: string } | typeof skipToken,
) => socialAccountsApi.list.useQuery({ variables });

export const invalidateSocialAccounts = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
): void => {
	// The declaration's own key builder, so this cannot desync from the cache
	// shape the list uses. The leaf prefix (no variables) marks every cached
	// organisation's list stale, a choice shared with the other migrated
	// families: only the mounted list refetches, the others are refreshed when
	// next read. Narrowing to one organisation needs `getKey({ tenantId })`.
	void queryClient.invalidateQueries({
		queryKey: socialAccountsApi.list.getKey(),
	});
	// The reconnect banner reads its own list, which never expires by itself:
	// whatever changes an account's connection also changes that list (#2946).
	void queryClient.invalidateQueries({
		queryKey: needsReconnectAccountsApi.list.getKey(),
	});
};

// Each mutation invalidates the whole list key after success so the UI never
// lies about connection state. Bodies use createUntypedString per repo
// convention (the generated bodies are UntypedNode fields).

export const useConnectDiscordWebhookMutation = () => {
	const queryClient = useQueryClient();

	return socialAccountsApi.connectDiscordWebhook.useMutation({
		onSuccess: () => invalidateSocialAccounts(queryClient),
	});
};

export const useConnectSocialAccountMutation = () => {
	const queryClient = useQueryClient();

	return socialAccountsApi.connect.useMutation({
		onSuccess: () => invalidateSocialAccounts(queryClient),
	});
};

export const useReconnectSocialAccountMutation = () => {
	const queryClient = useQueryClient();

	return socialAccountsApi.reconnect.useMutation({
		onSuccess: () => invalidateSocialAccounts(queryClient),
	});
};

export const useSetSocialAccountVisibilityMutation = () => {
	const queryClient = useQueryClient();

	return socialAccountsApi.setVisibility.useMutation({
		onSuccess: () => invalidateSocialAccounts(queryClient),
	});
};

export const useDisconnectSocialAccountMutation = () => {
	const queryClient = useQueryClient();

	return socialAccountsApi.disconnect.useMutation({
		onSuccess: () => invalidateSocialAccounts(queryClient),
	});
};
