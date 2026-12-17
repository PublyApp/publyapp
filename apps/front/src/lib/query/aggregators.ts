import {
	createUntypedArray,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import {
	type QueryClient,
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
} from '@org/client-ts/models/index';
import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { MutationFeedbackMeta } from '@org/shared-ts/lib/mutation-feedback/types';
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
	} | null;
};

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
};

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
}) =>
	useQuery({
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

export const useRemoveAggregatorKeyMutation = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...AGGREGATORS_QUERY_KEY, 'remove'],
		mutationFn: async ({ tenantId, kind }: KeyInput) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.aggregators.byKind(kind).connection.delete();
		},
		onSuccess: (_data, variables) =>
			invalidateAggregators(queryClient, variables.tenantId),
		meta: { successMessage: 'aggregator-connection-removed-success' },
	});
};

/** One account of an import, with the name the member knows it by. */
export type ImportTarget = { id: string; label: string };

type ImportVariables = KeyInput & {
	accounts: ImportTarget[];
	aggregatorName: string;
};

/** What one way of importing says when the API refuses; both name the
 * aggregator and the accounts, which the shared key texts cannot. */
type ImportWording = {
	name: string;
	notImportable: string;
	alreadyConnected: string;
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

const namedFailureToast = (
	error: unknown,
	variables: ImportVariables,
	wording: ImportWording,
): void => {
	const failure = toApiFailure(error);
	if (failure.kind !== 'problem' && failure.kind !== 'validation') {
		return;
	}
	const values = {
		name: variables.aggregatorName,
		accounts: variables.accounts.map((account) => account.label).join(', '),
	};
	const textKey = namedFailureTextKey(failure.translationKey, wording);
	if (textKey) {
		toastTranslated('error', textKey, 'settings', values);
	}
};

/** Import (or re-import: a refresh, never a duplicate) the chosen accounts. The
 * API re-checks every id against the aggregator's live list. Success refreshes
 * the listing, the accounts table, the Integrations banner and the composer's
 * destinations; a refusal reloads the listing and says which accounts and which
 * aggregator it is about. The other refusals use the shared failure toast. */
const useImportMutation = (
	wording: ImportWording,
	meta: MutationFeedbackMeta,
	onDone?: (variables: ImportVariables) => void,
) => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationKey: [...AGGREGATORS_QUERY_KEY, wording.name],
		mutationFn: async ({ tenantId, kind, accounts }: ImportVariables) => {
			const client = getClientManager().getOrCreateClient(tenantId);
			await client.aggregators.byKind(kind).importEscaped.post({
				aggregatorAccountIds: createUntypedArray(
					accounts.map((account) => createUntypedString(account.id)),
				),
			});
		},
		onSuccess: (_data, variables) => {
			invalidateAggregators(queryClient, variables.tenantId);
			invalidateSocialAccounts(queryClient, variables.tenantId);
			void invalidateTenantPublishTargets(queryClient, variables.tenantId);
			void queryClient.invalidateQueries({
				queryKey: needsReconnectAccountsQueryOptions.queryKey({
					tenantId: variables.tenantId,
				}),
			});
			onDone?.(variables);
		},
		// The listing may have changed under the member: reload it either way.
		onError: (error, variables) => {
			invalidateAggregators(queryClient, variables.tenantId);
			namedFailureToast(error, variables, wording);
		},
		meta: { ...meta, silentFailureKeys: NAMED_FAILURE_PROBLEMS },
	});
};

export const useImportAggregatorAccountsMutation = () =>
	useImportMutation(
		{
			name: 'import',
			notImportable: 'aggregator-import-not-importable',
			alreadyConnected: 'aggregator-import-already-connected',
		},
		{ successMessage: 'aggregator-accounts-imported' },
	);

/** « Re-synchroniser » on one broken account: the same import, its own words.
 * A success never claims the account works again: the aggregator does not say
 * whether the platform authorisation is still valid. */
export const useResyncAggregatorAccountMutation = () =>
	useImportMutation(
		{
			name: 'resync',
			notImportable: 'aggregator-resync-not-listed',
			alreadyConnected: 'aggregator-import-already-connected',
		},
		{ silentSuccess: true },
		(variables) =>
			toastTranslated('success', 'aggregator-resync-done', 'settings', {
				name: variables.aggregatorName,
			}),
	);
