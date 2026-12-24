import {
	createUntypedArray,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import {
	type QueryClient,
	useIsMutating,
	useMutation,
	useQuery,
	useQueryClient,
} from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import { toastTranslated } from '~/lib/mutation-feedback/mutation-toast';
import { invalidateTenantPublishTargets } from '~/lib/query/tenant-publish-targets';

import type { ApiClient } from '@org/client-ts/apiClient';
import type {
	FindAggregatorsForTenantResponse,
	ListAggregatorAccountsForTenantResponse,
	SocialAccountListItem,
} from '@org/client-ts/models/index';
import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';
import { buildScopedQueryOptions } from '@org/shared-ts/lib/query/create-hooks';

import { needsReconnectAccountsQueryOptions } from './needs-reconnect-accounts';
import { invalidateSocialAccounts } from './social-accounts';

const AGGREGATORS_QUERY_KEY = ['tenant-aggregators'] as const;

/** One aggregator the organisation can connect, as the API describes it: the
 * name, help link and platforms come from the adapter, never from this front. */
export type AggregatorRow = {
	kind: string;
	displayName: string;
	keyHelpUrl: string;
	supportedPlatforms: string[];
	connection: {
		isActive: boolean;
		keyHint: string;
		lastCheckedAt: Date | null;
		lastError: string | null;
		/** The aggregator tells us how our posts ended, without us asking. */
		reportsResults: boolean;
		/** Text key of why it does not, when it said so. */
		reportsFailureKey: string | null;
	} | null;
};

/** What `webhookFailure` says, as `settings` texts; an unknown code shows no cause. */
const REPORTS_FAILURE_KEYS = new Map([
	['key_refused', 'aggregator-reports-key-refused'],
	['not_allowed', 'aggregator-reports-not-allowed'],
	['plan_blocked', 'aggregator-reports-plan-blocked'],
	['refused', 'aggregator-reports-refused'],
	['unreachable', 'aggregator-reports-unreachable'],
	['no_public_address', 'aggregator-reports-no-public-address'],
]);

export const toAggregatorRows = (
	response: FindAggregatorsForTenantResponse | null | undefined,
): AggregatorRow[] =>
	(response?.aggregators ?? []).map((item) => ({
		kind: item.kind ?? '',
		displayName: item.displayName ?? '',
		keyHelpUrl: item.keyHelpUrl ?? '',
		supportedPlatforms: item.supportedPlatforms ?? [],
		// The generated client can hand back an empty object for `connection: null`.
		connection: item.connection?.status
			? {
					isActive: item.connection.status === 'active',
					keyHint: item.connection.keyHint ?? '',
					lastCheckedAt: item.connection.lastCheckedAt ?? null,
					lastError: item.connection.lastError ?? null,
					reportsResults: item.connection.reportsResults === true,
					reportsFailureKey:
						REPORTS_FAILURE_KEYS.get(item.connection.webhookFailure ?? '') ??
						null,
				}
			: null,
	}));

export const aggregatorsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindAggregatorsForTenantResponse,
	{ tenantId: string }
>(
	'tenant',
	{
		queryKeyFn: () => [...AGGREGATORS_QUERY_KEY],
		fetcher: async (client) => {
			const result = await client.aggregators.get();
			if (!result) {
				throw new Error('aggregators result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useAggregatorsQuery = (variables: { tenantId: string }) =>
	useQuery({
		queryKey: aggregatorsQueryOptions.queryKey(variables),
		queryFn: () => aggregatorsQueryOptions.fetcher(variables),
	});

export const invalidateAggregators = (
	queryClient: QueryClient,
	tenantId: string,
): void => {
	void queryClient.invalidateQueries({
		queryKey: aggregatorsQueryOptions.queryKey({ tenantId }),
	});
};

/** One platform account an aggregator lists for import. `supported` is the
 * API's fail-closed answer: an unsupported row is shown disabled, never
 * importable. */
export type AggregatorAccountRow = {
	id: string;
	provider: string;
	handle: string;
	supported: boolean;
	alreadyImported: boolean;
	/** The failure code of an account the aggregator reports unusable, else null. */
	failureReason: string | null;
};

/** What `health` says about a listed account, as the codes the table uses. */
const HEALTH_REASONS = new Map([
	['needs_reconnection', 'aggregator_needs_reconnection'],
	['cannot_post', 'aggregator_cannot_post'],
]);

/** Fail-closed mapper: a row without an aggregator id is dropped rather than
 * rendered as an unimportable account. */
export const toAggregatorAccountRows = (
	response: ListAggregatorAccountsForTenantResponse | null | undefined,
): AggregatorAccountRow[] => {
	const rows: AggregatorAccountRow[] = [];

	for (const item of response?.accounts ?? []) {
		const id = item.aggregatorAccountId;
		if (!id) {
			continue;
		}

		rows.push({
			id,
			provider: item.provider ?? '',
			handle: item.handle ?? '',
			supported: item.supported === true,
			alreadyImported: item.alreadyImported === true,
			failureReason: HEALTH_REASONS.get(item.health ?? '') ?? null,
		});
	}

	return rows;
};

/** The accounts listing is a child of the list family: the factory appends the
 * tenant to `queryKeyFn`, so sharing the aggregators root puts `{ kind }` under
 * `['tenant', 'tenant-aggregators', tenantId]` and `invalidateAggregators`
 * reaches it with one prefix. */
export const aggregatorAccountsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	ListAggregatorAccountsForTenantResponse,
	{ kind: string }
>(
	'tenant',
	{
		queryKeyFn: () => [...AGGREGATORS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.aggregators
				.byKind(variables.kind)
				.accounts.get();
			if (!result) {
				throw new Error('aggregator accounts result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useAggregatorAccountsQuery = (variables: {
	tenantId: string;
	kind: string;
	enabled: boolean;
}) => {
	const query = useQuery({
		...aggregatorAccountsQueryOptions,
		queryKey: aggregatorAccountsQueryOptions.queryKey({
			tenantId: variables.tenantId,
			kind: variables.kind,
		}),
		queryFn: () =>
			aggregatorAccountsQueryOptions.fetcher({
				tenantId: variables.tenantId,
				kind: variables.kind,
			}),
		enabled: variables.enabled,
	});
	// A failed reload keeps the list already shown.
	if (query.isRefetchError) {
		return { ...query, isError: false, error: null };
	}

	return query;
};

type KeyInput = { tenantId: string; kind: string };

/** Save or rotate the key: the API checks it with the aggregator first. The key
 * only ever lives in form state and in this one request. */
export const useSaveAggregatorKeyMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...AGGREGATORS_QUERY_KEY, 'save'],
		mutationFn: async ({
			tenantId,
			kind,
			apiKey,
		}: KeyInput & { apiKey: string }) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.aggregators.byKind(kind).connection.put({
				apiKey: createUntypedString(apiKey),
			});
		},
		onSuccess: (_data, variables) =>
			invalidateAggregators(queryClient, variables.tenantId),
		meta: {
			successMessage: 'aggregator-key-saved',
			validationHandledByForm: true,
		},
	});
};

export const useTestAggregatorKeyMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...AGGREGATORS_QUERY_KEY, 'test'],
		mutationFn: async ({ tenantId, kind }: KeyInput) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.aggregators.byKind(kind).connection.check.post();
		},
		onSuccess: (_data, variables) =>
			invalidateAggregators(queryClient, variables.tenantId),
		meta: { successMessage: 'aggregator-key-checked' },
	});
};

const WEBHOOK_KEPT_ANSWER = 'aggregator-connection-removed-webhook-kept';

export const useRemoveAggregatorKeyMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...AGGREGATORS_QUERY_KEY, 'remove'],
		mutationFn: async ({
			tenantId,
			kind,
		}: KeyInput & { aggregatorName: string }) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			return client.aggregators.byKind(kind).connection.delete();
		},
		onSuccess: (answer, variables) => {
			invalidateAggregators(queryClient, variables.tenantId);
			if (answer?.key === WEBHOOK_KEPT_ANSWER) {
				toastTranslated('error', 'aggregator-webhook-kept', 'common', {
					name: variables.aggregatorName,
				});
			}
		},
		meta: { successMessage: 'aggregator-connection-removed-success' },
	});
};

type ImportTarget = { id: string; label: string };

type ImportVariables = KeyInput & {
	accounts: ImportTarget[];
	aggregatorName: string;
};

type ImportWording = {
	name: string;
	notImportable: string;
	alreadyConnected: string;
	/** Toast for the chosen pages that come back usable. */
	done: string;
};

const PROVIDER_UNREACHABLE_PROBLEM = 'provider-unreachable';
const NOT_IMPORTABLE_PROBLEM = 'aggregator-account-not-importable';
const ALREADY_CONNECTED_PROBLEM = 'aggregator-account-already-connected';
const NAMED_FAILURE_PROBLEMS = [
	PROVIDER_UNREACHABLE_PROBLEM,
	NOT_IMPORTABLE_PROBLEM,
	ALREADY_CONNECTED_PROBLEM,
];

const namedFailureTextKey = (
	translationKey: string | undefined,
	wording: ImportWording,
): string | undefined => {
	switch (translationKey) {
		case PROVIDER_UNREACHABLE_PROBLEM:
			return 'aggregator-accounts-unreachable';
		case NOT_IMPORTABLE_PROBLEM:
			return wording.notImportable;
		case ALREADY_CONNECTED_PROBLEM:
			return wording.alreadyConnected;
		default:
			return undefined;
	}
};

/** The accounts a refusal is about: the API quotes the refused ids in
 * `errors.aggregatorAccountIds`. Undefined when it does not say which. */
const refusedLabels = (
	failure: ApiFailure,
	accounts: ImportTarget[],
): string[] | undefined => {
	if (accounts.length === 1) {
		return [accounts[0].label];
	}
	if (failure.kind !== 'validation') {
		return undefined;
	}
	const messages = failure.fieldErrors.aggregatorAccountIds ?? [];
	const named = accounts.filter((account) =>
		messages.some((message) => message.startsWith(`'${account.id}' `)),
	);
	return named.length > 0 ? named.map((account) => account.label) : undefined;
};

const namedFailureToast = (
	failure: ApiFailure,
	variables: ImportVariables,
	wording: ImportWording,
): void => {
	if (failure.kind !== 'problem' && failure.kind !== 'validation') {
		return;
	}
	const textKey = namedFailureTextKey(failure.translationKey, wording);
	if (!textKey) {
		return;
	}
	const labels =
		textKey === 'aggregator-accounts-unreachable'
			? variables.accounts.map((account) => account.label)
			: refusedLabels(failure, variables.accounts);
	// Which accounts is unknown: say "at least one" rather than blame them all.
	toastTranslated('error', labels ? textKey : `${textKey}-some`, 'common', {
		name: variables.aggregatorName,
		accounts: (labels ?? []).join(', '),
	});
};

const importMutationKey = (name: string) => [...AGGREGATORS_QUERY_KEY, name];

/** True while a re-sync of this account is in flight, wherever it started. */
export const useIsResyncing = (aggregatorAccountId: string): boolean =>
	useIsMutating({
		mutationKey: importMutationKey('resync'),
		predicate: (mutation) =>
			(mutation.state.variables as ImportVariables | undefined)?.accounts.some(
				(account) => account.id === aggregatorAccountId,
			) ?? false,
	}) > 0;

const OUTCOME_KEYS = new Map([
	['aggregator_needs_reconnection', 'aggregator-outcome-needs-reconnection'],
	['aggregator_cannot_post', 'aggregator-outcome-cannot-post'],
]);

/** The API answers with the state of each page it imported. The usable pages
 * are told as such; the others say why, grouped by reason, and a page missing
 * from the answer is never taken for a usable one. All texts are in `common`: the
 * answer can arrive after the member left the page. */
const reportOutcome = (
	answer: SocialAccountListItem[],
	variables: ImportVariables,
	wording: ImportWording,
): void => {
	const byId = new Map(answer.map((item) => [item.externalAccountId, item]));
	const usable: string[] = [];
	const failing = new Map<string, string[]>();
	for (const target of variables.accounts) {
		const found = byId.get(target.id);
		if (found?.status === 'active') {
			usable.push(target.label);
			continue;
		}
		const key =
			OUTCOME_KEYS.get(found?.failureReason ?? '') ??
			'aggregator-outcome-unknown';
		failing.set(key, [...(failing.get(key) ?? []), target.label]);
	}
	const name = variables.aggregatorName;
	if (usable.length > 0) {
		toastTranslated('success', wording.done, 'common', {
			name,
			accounts: usable.join(', '),
		});
	}
	for (const [key, labels] of failing) {
		toastTranslated('error', key, 'common', {
			name,
			accounts: labels.join(', '),
		});
	}
};

/** Import (or re-import: a refresh) the chosen accounts. */
const useImportMutation = (wording: ImportWording) => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: importMutationKey(wording.name),
		mutationFn: async ({ tenantId, kind, accounts }: ImportVariables) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			const answer = await client.aggregators.byKind(kind).importEscaped.post({
				aggregatorAccountIds: createUntypedArray(
					accounts.map((account) => createUntypedString(account.id)),
				),
			});
			return answer?.accounts ?? [];
		},
		onSuccess: (answer, variables) => {
			invalidateAggregators(queryClient, variables.tenantId);
			invalidateSocialAccounts(queryClient, variables.tenantId);
			void invalidateTenantPublishTargets(queryClient, variables.tenantId);
			void queryClient.invalidateQueries({
				queryKey: needsReconnectAccountsQueryOptions.queryKey({
					tenantId: variables.tenantId,
				}),
			});
			reportOutcome(answer, variables, wording);
		},
		// Reload only when a page is gone: any other refusal leaves the list as it
		// is, and a reload spends one more call of the same rate limit.
		onError: (error, variables) => {
			const failure = toApiFailure(error);
			if (
				(failure.kind === 'problem' || failure.kind === 'validation') &&
				failure.translationKey === NOT_IMPORTABLE_PROBLEM
			) {
				invalidateAggregators(queryClient, variables.tenantId);
			}
			namedFailureToast(failure, variables, wording);
		},
		meta: { silentSuccess: true, silentFailureKeys: NAMED_FAILURE_PROBLEMS },
	});
};

export const useImportAggregatorAccountsMutation = () =>
	useImportMutation({
		name: 'import',
		notImportable: 'aggregator-import-not-importable',
		alreadyConnected: 'aggregator-import-already-connected',
		done: 'aggregator-accounts-imported',
	});

/** « Re-synchroniser » on one broken account: the same import, its own words.
 * It says only what is known: Zernio no longer reports a problem. */
export const useResyncAggregatorAccountMutation = () =>
	useImportMutation({
		name: 'resync',
		notImportable: 'aggregator-resync-not-listed',
		alreadyConnected: 'aggregator-import-already-connected',
		done: 'aggregator-resync-no-problem',
	});
