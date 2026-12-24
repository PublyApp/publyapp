import { createUntypedString } from '@microsoft/kiota-abstractions';
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';

import type { ApiClient } from '@org/client-ts/apiClient';
import { buildScopedQueryOptions } from '@org/shared-ts/lib/query/create-hooks';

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

const SOCIAL_ACCOUNTS_QUERY_KEY = ['tenant-social-accounts'] as const;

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

/** The list has no filters of its own; only the tenant the factory scopes it to. */
type SocialAccountsQueryVariables = { tenantId: string };

export const socialAccountsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	SocialAccountsWireResponse,
	SocialAccountsQueryVariables
>(
	'tenant',
	{
		queryKeyFn: () => [...SOCIAL_ACCOUNTS_QUERY_KEY],
		fetcher: async (client) => {
			const result = await client.socialAccounts.get();
			if (!result) {
				throw new Error('social accounts result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useSocialAccountsQuery = (variables: { tenantId: string }) =>
	useQuery({
		queryKey: socialAccountsQueryOptions.queryKey(variables),
		queryFn: () => socialAccountsQueryOptions.fetcher(variables),
	});

export const invalidateSocialAccounts = (
	queryClient: QueryClient,
	tenantId: string,
): void => {
	// Reuse the factory's own queryKey builder so this can never desync from
	// the real cache key shape.
	void queryClient.invalidateQueries({
		queryKey: socialAccountsQueryOptions.queryKey({ tenantId }),
	});
};

// ── Mutations ──────────────────────────────────────────────────────
// Each one invalidates the whole list key after success so the UI never
// lies about connection state. Bodies use createUntypedString per repo
// convention (the generated bodies are UntypedNode fields).

export type ConnectSocialAccountInput = {
	tenantId: string;
	identifier: string;
	appPassword: string;
};

/** Discord has no OAuth: the pasted webhook URL is verified and stored by the
 * API in one call. The URL is a secret; it only ever lives in the form state. */
export const useConnectDiscordWebhookMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...SOCIAL_ACCOUNTS_QUERY_KEY, 'discord-webhook'],
		mutationFn: async ({
			tenantId,
			webhookUrl,
			socialAccountId,
		}: {
			tenantId: string;
			webhookUrl: string;
			/** Set when reconnecting: that account takes the pasted webhook. */
			socialAccountId?: string;
		}) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.socialAccounts.discordWebhook.post({
				webhookUrl: createUntypedString(webhookUrl),
				socialAccountId:
					socialAccountId === undefined
						? undefined
						: createUntypedString(socialAccountId),
			});
		},
		onSuccess: (_data, variables) =>
			invalidateSocialAccounts(queryClient, variables.tenantId),
		meta: {
			successMessage: 'social-account-discord-webhook-connected',
			validationHandledByForm: true,
		},
	});
};

export const useConnectSocialAccountMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...SOCIAL_ACCOUNTS_QUERY_KEY, 'connect'],
		mutationFn: async ({
			tenantId,
			identifier,
			appPassword,
		}: ConnectSocialAccountInput) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			// C2's ConnectSocialAccountBody carries ONLY identifier +
			// appPassword; the attachment step goes through the PUT projects
			// endpoint afterwards.
			await client.socialAccounts.connect.post({
				identifier: createUntypedString(identifier),
				appPassword: createUntypedString(appPassword),
			});
		},
		onSuccess: (_data, variables) =>
			invalidateSocialAccounts(queryClient, variables.tenantId),
		meta: {
			successMessage: 'social-account-connected',
			validationHandledByForm: true,
		},
	});
};

export const useReconnectSocialAccountMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...SOCIAL_ACCOUNTS_QUERY_KEY, 'reconnect'],
		mutationFn: async ({
			tenantId,
			socialAccountId,
			appPassword,
		}: {
			tenantId: string;
			socialAccountId: string;
			appPassword: string;
		}) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.socialAccounts
				.bySocialAccountId(socialAccountId)
				.reconnect.post({
					appPassword: createUntypedString(appPassword),
				});
		},
		onSuccess: (_data, variables) =>
			invalidateSocialAccounts(queryClient, variables.tenantId),
		meta: {
			successMessage: 'social-account-reconnected',
			validationHandledByForm: true,
		},
	});
};

/** Default visibility of a Mastodon / Pixelfed account: every post published to
 * it from now on is sent with it (#2186). */
export const useSetSocialAccountVisibilityMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...SOCIAL_ACCOUNTS_QUERY_KEY, 'visibility'],
		mutationFn: async ({
			tenantId,
			socialAccountId,
			visibility,
		}: {
			tenantId: string;
			socialAccountId: string;
			visibility: SocialVisibility;
		}) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.socialAccounts
				.bySocialAccountId(socialAccountId)
				.visibility.put({ visibility: createUntypedString(visibility) });
		},
		onSuccess: (_data, variables) =>
			invalidateSocialAccounts(queryClient, variables.tenantId),
		meta: {
			successMessage: 'social-account-visibility-updated',
			validationHandledByForm: true,
		},
	});
};

export const useDisconnectSocialAccountMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...SOCIAL_ACCOUNTS_QUERY_KEY, 'disconnect'],
		mutationFn: async ({
			tenantId,
			socialAccountId,
		}: {
			tenantId: string;
			socialAccountId: string;
		}) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.socialAccounts
				.bySocialAccountId(socialAccountId)
				.disconnect.post();
		},
		onSuccess: (_data, variables) =>
			invalidateSocialAccounts(queryClient, variables.tenantId),
		// C2's SHIPPED key — disconnect adds NO new i18n entry (plan Task 1).
		meta: { successMessage: 'social-account-disconnected-success' },
	});
};
