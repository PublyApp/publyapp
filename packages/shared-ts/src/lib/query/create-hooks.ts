import { toApiFailure } from '../api-failure/to-api-failure';
import type { ApiFailure } from '../api-failure/types';
import type { MutationFeedbackMeta } from '../mutation-feedback/types';
import type { QueryArgumentRecord, QueryKeySegment } from './keys';
import type {
	ClientAccessor,
	QueryScope,
	QueryErrorHandlers,
	QueryFactoryOptions,
} from './types';

type TenantQueryVariables<TVariables> = { tenantId?: string } & Omit<
	TVariables,
	'tenantId'
>;

type TenantQueryVariablesRequired<TVariables> = { tenantId: string } & Omit<
	TVariables,
	'tenantId'
>;

type QueryBaseOptions<TError = Error> = {
	onError?: (error: TError) => void;
};

// NOTE: these were previously `Omit<QueryBaseOptions<TError>, 'queryKey' | 'fetcher'>`
// (and similar) even though `QueryBaseOptions` never declared those keys — a no-op
// Omit. `Omit` over a type with a string index signature widened `keyof` and could
// make TS lose the precise `onError` property type on destructure (surfaces as
// bogus "Argument of type 'unknown' is not assignable to ((error: TError) => void)"
// errors at every call site). Plain aliases keep the identical type, without the bug.
//
// `QueryBaseOptions` carries no open string index signature: the factory forwarded
// only its own `onError` plus the `meta` declared below. TanStack's option surface
// (`staleTime`, `enabled`, `retry`, ...) is applied by the caller on the
// `useQuery`/`useMutation` call it builds from this object, never through here.
type BaseQueryOptions<TError = Error> = QueryBaseOptions<TError>;

type BaseMutationOptions<TError = Error> = QueryBaseOptions<TError> & {
	meta: MutationFeedbackMeta;
};

type ScopedQueryConfig<TApiClient, TData, TFetchedVariables, TError = Error> = {
	queryKeyFn: () => QueryKeySegment[];
	fetcher: (client: TApiClient, variables: TFetchedVariables) => Promise<TData>;
	handlers?: QueryErrorHandlers;
} & BaseQueryOptions<TError>;

// Mutation variable bags are constrained to `object`, not to
// `QueryArgumentRecord`: the factory only spreads them and forwards them to the
// caller's `mutationFn`, never reading a value or folding them into a key, so
// their contents are opaque here. Their inputs may legitimately be something a
// query-key segment could never hold — a `File` for a multipart upload, for
// example — so claiming they are query arguments would be a lie. `object` still
// rejects a primitive (a string/number/boolean is not a variable bag) while
// admitting every real bag shape.
type ScopedMutationConfig<
	TApiClient,
	TData,
	TFetchedVariables,
	TError = Error,
> = {
	mutationKeyFn: () => QueryKeySegment[];
	mutationFn: (
		client: TApiClient,
		variables: TFetchedVariables,
	) => Promise<TData>;
	handlers?: QueryErrorHandlers;
} & BaseMutationOptions<TError>;

type TenantQueryConfig<
	TApiClient,
	TData,
	TVariables extends QueryArgumentRecord,
	TError = Error,
> = ScopedQueryConfig<
	TApiClient,
	TData,
	TenantQueryVariablesRequired<TVariables>,
	TError
>;

type TenantMutationConfig<
	TApiClient,
	TData,
	TVariables extends object,
	TError = Error,
> = ScopedMutationConfig<
	TApiClient,
	TData,
	TenantQueryVariablesRequired<TVariables>,
	TError
>;

type SessionQueryConfig<
	TApiClient,
	TData,
	TVariables extends QueryArgumentRecord,
	TError = Error,
> = ScopedQueryConfig<TApiClient, TData, TVariables, TError>;

type SessionMutationConfig<
	TApiClient,
	TData,
	TVariables extends object,
	TError = Error,
> = ScopedMutationConfig<TApiClient, TData, TVariables, TError>;

type QueryFactoryOptionsForClient<TApiClient> = QueryFactoryOptions<TApiClient>;

/** The scopes that read through a session-scoped client (no tenant id). */
type SessionScope = Exclude<QueryScope, 'tenant'>;

type ScopedKeyPart = {
	tenantId?: string;
	variables?: QueryArgumentRecord;
};

type ScopedCall<TApiClient, TFetchedVariables> = {
	client: TApiClient;
	variables: TFetchedVariables;
};

/**
 * The one varying step between scopes: how a variable bag becomes the client
 * call (and, for a query, the tenant/variable part of its key). Everything else
 * in a scoped query/mutation options object is built once by the shared core.
 */
type ScopeStrategy<TApiClient, TInputVariables, TFetchedVariables> = {
	scope: QueryScope;
	call: (
		clientAccessor: ClientAccessor<TApiClient>,
		variables: TInputVariables,
		handlers: QueryErrorHandlers,
	) => ScopedCall<TApiClient, TFetchedVariables>;
};

type QueryScopeStrategy<TApiClient, TInputVariables, TFetchedVariables> =
	ScopeStrategy<TApiClient, TInputVariables, TFetchedVariables> & {
		keyPart: (
			variables: TInputVariables,
			handlers: QueryErrorHandlers,
		) => ScopedKeyPart;
	};

export type ScopedQueryOptions<TInputVariables, TData, TError = Error> = {
	queryKey: (variables: TInputVariables) => QueryKeySegment[];
	fetcher: (variables: TInputVariables) => Promise<TData>;
	onError?: (error: TError) => void;
};

export type ScopedMutationOptions<TInputVariables, TData, TError = Error> = {
	mutationKey: QueryKeySegment[];
	mutationFn: (variables: TInputVariables) => Promise<TData>;
	onError?: (error: TError) => void;
	meta: MutationFeedbackMeta;
};

const normalizeTenantId = (
	tenantId: string | undefined,
): string | undefined => {
	const normalized = tenantId?.trim();
	if (normalized) {
		return normalized;
	}
	return undefined;
};

const mergeHandlers = (
	localHandlers?: QueryErrorHandlers,
	globalHandlers?: QueryErrorHandlers,
): QueryErrorHandlers => ({
	onLogout: localHandlers?.onLogout ?? globalHandlers?.onLogout,
	onToast: localHandlers?.onToast ?? globalHandlers?.onToast,
	resolveTenant: localHandlers?.resolveTenant ?? globalHandlers?.resolveTenant,
});

const shouldLogoutForScope = (scope: QueryScope): boolean =>
	scope === 'tenant' || scope === 'staff';

const resolveTenantId = <TVariables>(
	variables: TenantQueryVariables<TVariables>,
	handlers?: QueryErrorHandlers,
): string | undefined => {
	const fromVariables = normalizeTenantId(variables.tenantId);
	if (fromVariables) {
		return fromVariables;
	}

	const fromHandler =
		typeof handlers?.resolveTenant === 'function'
			? handlers.resolveTenant()
			: undefined;

	return normalizeTenantId(fromHandler);
};

const stripUndefinedVariables = (
	variables?: QueryArgumentRecord,
): QueryArgumentRecord | undefined => {
	if (!variables) {
		return undefined;
	}

	const entries = Object.entries(variables).filter(
		([, value]) => value !== undefined,
	);
	if (entries.length === 0) {
		return undefined;
	}

	entries.sort(([left], [right]) => left.localeCompare(right));
	return Object.fromEntries(entries);
};

const stripTenantIdFromVariables = <TVariables extends QueryArgumentRecord>(
	variables?: TenantQueryVariables<TVariables>,
): QueryArgumentRecord | undefined => {
	if (!variables) {
		return undefined;
	}

	// `Omit` over a generic bag does not reduce to an index signature for TS,
	// but every remaining value came from `TVariables extends QueryArgumentRecord`.
	const { tenantId: _tenantId, ...rest } = variables;
	return stripUndefinedVariables(rest as QueryArgumentRecord);
};

/** The one tenant-id guard: a missing or blank id means the caller's tenant
 * was never resolved, so the request must fail loudly. */
export const requireTenantId = (
	tenantId: string | null | undefined,
): string => {
	const normalized = tenantId?.trim();
	if (!normalized) {
		throw new Error('tenantId is required to create tenant-scoped client');
	}

	return normalized;
};

const resolveRequiredTenantId = <TVariables>(
	variables: TenantQueryVariables<TVariables>,
	handlers: QueryErrorHandlers,
): string => requireTenantId(resolveTenantId(variables, handlers));

const composeOnError = <TError>(
	localOnError: ((error: TError) => void) | undefined,
	generatedOnError: (error: TError) => void,
) =>
	localOnError === undefined
		? generatedOnError
		: (error: TError) => {
				try {
					generatedOnError(error);
				} finally {
					localOnError(error);
				}
			};

// Generic over TError so its return type structurally matches composeOnError's
// `(error: TError) => void` slot at every call site: the body only ever forwards
// to `toApiFailure(unknown)`, so this is sound for any TError, not just `unknown`.
const makeErrorHandler = <TError>(
	scope: QueryScope,
	handlers?: QueryErrorHandlers,
): ((error: TError) => void) => {
	return (error) => {
		const failure = toApiFailure(error);
		if (failure.kind === 'abort') {
			return;
		}

		if (shouldLogoutForScope(scope) && getFailureStatus(failure) === 401) {
			handlers?.onLogout?.(failure);
			return;
		}

		handlers?.onToast?.(failure, { scope });
	};
};

const getFailureStatus = (failure: ApiFailure): number | undefined =>
	failure.kind === 'problem' || failure.kind === 'validation'
		? failure.status
		: undefined;

const buildScopedQueryKey = (
	scope: QueryScope,
	queryKey: QueryKeySegment[],
	tenantId?: string,
	variables?: QueryArgumentRecord,
) => {
	const key: QueryKeySegment[] = [scope, ...queryKey];

	if (tenantId) {
		key.push(tenantId);
	}

	if (variables) {
		key.push(variables);
	}

	return key;
};

/**
 * Prepends the scope prefix `buildScopedQueryKey` bakes into every generated
 * query/mutation key — the one place that prefix is defined. Use this at
 * invalidation call sites instead of hand-writing `['staff', ...KEY]`, so a
 * future change to the prefix can never silently desync a hand-assembled key
 * from what the factory actually produced (a no-op `invalidateQueries` that
 * fails without an error).
 */
export const scopedKey = (
	scope: QueryScope,
	queryKey: readonly QueryKeySegment[],
): QueryKeySegment[] => [scope, ...queryKey];

const sessionClient = <TApiClient>(
	scope: SessionScope,
	clientAccessor: ClientAccessor<TApiClient>,
): TApiClient =>
	scope === 'staff'
		? clientAccessor.getOrCreateStaffClient()
		: clientAccessor.getOrCreateAnonymousClient();

const createSessionCall = <TApiClient, TVariables>(
	scope: SessionScope,
	clientAccessor: ClientAccessor<TApiClient>,
	variables: TVariables,
): ScopedCall<TApiClient, TVariables> => ({
	client: sessionClient(scope, clientAccessor),
	variables,
});

const sessionQueryStrategy = <
	TApiClient,
	TVariables extends QueryArgumentRecord,
>(
	scope: SessionScope,
): QueryScopeStrategy<TApiClient, TVariables, TVariables> => ({
	scope,
	keyPart: (variables) => ({
		variables: stripUndefinedVariables(variables),
	}),
	call: (clientAccessor, variables) =>
		createSessionCall(scope, clientAccessor, variables),
});

const sessionMutationStrategy = <TApiClient, TVariables extends object>(
	scope: SessionScope,
): ScopeStrategy<TApiClient, TVariables, TVariables> => ({
	scope,
	call: (clientAccessor, variables) =>
		createSessionCall(scope, clientAccessor, variables),
});

const createTenantCall = <TApiClient, TVariables>(
	clientAccessor: ClientAccessor<TApiClient>,
	variables: TenantQueryVariables<TVariables>,
	handlers: QueryErrorHandlers,
): ScopedCall<TApiClient, TenantQueryVariablesRequired<TVariables>> => {
	const tenantId = resolveRequiredTenantId(variables, handlers);
	return {
		client: clientAccessor.getOrCreateClient(tenantId),
		variables: { ...variables, tenantId },
	};
};

// A tenant query key resolves the tenant (variable or handler fallback) and
// keeps the remaining arguments; the tenantId is its own key segment.
const tenantQueryStrategy = <
	TApiClient,
	TVariables extends QueryArgumentRecord,
>(): QueryScopeStrategy<
	TApiClient,
	TenantQueryVariables<TVariables>,
	TenantQueryVariablesRequired<TVariables>
> => ({
	scope: 'tenant',
	keyPart: (variables, handlers) => ({
		tenantId: resolveRequiredTenantId(variables, handlers),
		variables: stripTenantIdFromVariables(variables),
	}),
	call: (clientAccessor, variables, handlers) =>
		createTenantCall(clientAccessor, variables, handlers),
});

// A tenant mutation key is built at mutation-create time, with no variables, so
// the tenant resolution happens only in the call.
const tenantMutationStrategy = <
	TApiClient,
	TVariables extends object,
>(): ScopeStrategy<
	TApiClient,
	TenantQueryVariables<TVariables>,
	TenantQueryVariablesRequired<TVariables>
> => ({
	scope: 'tenant',
	call: (clientAccessor, variables, handlers) =>
		createTenantCall(clientAccessor, variables, handlers),
});

const buildScopedQueryOptionsForStrategy = <
	TApiClient,
	TData,
	TInputVariables,
	TFetchedVariables,
	TError = Error,
>(
	strategy: QueryScopeStrategy<TApiClient, TInputVariables, TFetchedVariables>,
	config: ScopedQueryConfig<TApiClient, TData, TFetchedVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
): ScopedQueryOptions<TInputVariables, TData, TError> => {
	const {
		queryKeyFn,
		fetcher,
		handlers: localHandlers,
		onError: localOnError,
		...restOptions
	} = config;
	const mergedHandlers = mergeHandlers(localHandlers, options.handlers);
	const queryKey = queryKeyFn();

	return {
		queryKey: (variables: TInputVariables) => {
			const keyPart = strategy.keyPart(variables, mergedHandlers);
			return buildScopedQueryKey(
				strategy.scope,
				queryKey,
				keyPart.tenantId,
				keyPart.variables,
			);
		},
		fetcher: async (variables: TInputVariables): Promise<TData> => {
			const call = strategy.call(
				options.clientAccessor,
				variables,
				mergedHandlers,
			);
			return fetcher(call.client, call.variables);
		},
		onError: composeOnError<TError>(
			localOnError,
			makeErrorHandler<TError>(strategy.scope, mergedHandlers),
		),
		...restOptions,
	};
};

const buildScopedMutationOptionsForStrategy = <
	TApiClient,
	TData,
	TInputVariables,
	TFetchedVariables,
	TError = Error,
>(
	strategy: ScopeStrategy<TApiClient, TInputVariables, TFetchedVariables>,
	config: ScopedMutationConfig<TApiClient, TData, TFetchedVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
): ScopedMutationOptions<TInputVariables, TData, TError> => {
	const {
		mutationKeyFn,
		mutationFn,
		handlers: localHandlers,
		onError: localOnError,
		...restOptions
	} = config;
	const mergedHandlers = mergeHandlers(localHandlers, options.handlers);
	const mutationKey = mutationKeyFn();

	return {
		mutationKey: buildScopedQueryKey(strategy.scope, mutationKey),
		mutationFn: async (variables: TInputVariables): Promise<TData> => {
			const call = strategy.call(
				options.clientAccessor,
				variables,
				mergedHandlers,
			);
			return mutationFn(call.client, call.variables);
		},
		onError: composeOnError<TError>(
			localOnError,
			makeErrorHandler<TError>(strategy.scope, mergedHandlers),
		),
		...restOptions,
	};
};

export function buildScopedQueryOptions<
	TApiClient,
	TData,
	TVariables extends QueryArgumentRecord = QueryArgumentRecord,
	TError = Error,
>(
	scope: 'tenant',
	config: TenantQueryConfig<TApiClient, TData, TVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
): ScopedQueryOptions<TenantQueryVariables<TVariables>, TData, TError>;
export function buildScopedQueryOptions<
	TApiClient,
	TData,
	TVariables extends QueryArgumentRecord = QueryArgumentRecord,
	TError = Error,
>(
	scope: SessionScope,
	config: SessionQueryConfig<TApiClient, TData, TVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
): ScopedQueryOptions<TVariables, TData, TError>;
export function buildScopedQueryOptions<
	TApiClient,
	TData,
	TVariables extends QueryArgumentRecord = QueryArgumentRecord,
	TError = Error,
>(
	scope: QueryScope,
	config:
		| TenantQueryConfig<TApiClient, TData, TVariables, TError>
		| SessionQueryConfig<TApiClient, TData, TVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
):
	| ScopedQueryOptions<TVariables, TData, TError>
	| ScopedQueryOptions<TenantQueryVariables<TVariables>, TData, TError> {
	if (scope === 'tenant') {
		return buildScopedQueryOptionsForStrategy(
			tenantQueryStrategy<TApiClient, TVariables>(),
			config as TenantQueryConfig<TApiClient, TData, TVariables, TError>,
			options,
		);
	}

	return buildScopedQueryOptionsForStrategy(
		sessionQueryStrategy<TApiClient, TVariables>(scope),
		config as SessionQueryConfig<TApiClient, TData, TVariables, TError>,
		options,
	);
}

export function buildScopedMutationOptions<
	TApiClient,
	TData,
	TVariables extends object = QueryArgumentRecord,
	TError = Error,
>(
	scope: 'tenant',
	config: TenantMutationConfig<TApiClient, TData, TVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
): ScopedMutationOptions<TenantQueryVariables<TVariables>, TData, TError>;
export function buildScopedMutationOptions<
	TApiClient,
	TData,
	TVariables extends object = QueryArgumentRecord,
	TError = Error,
>(
	scope: SessionScope,
	config: SessionMutationConfig<TApiClient, TData, TVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
): ScopedMutationOptions<TVariables, TData, TError>;
export function buildScopedMutationOptions<
	TApiClient,
	TData,
	TVariables extends object = QueryArgumentRecord,
	TError = Error,
>(
	scope: QueryScope,
	config:
		| TenantMutationConfig<TApiClient, TData, TVariables, TError>
		| SessionMutationConfig<TApiClient, TData, TVariables, TError>,
	options: QueryFactoryOptionsForClient<TApiClient>,
):
	| ScopedMutationOptions<TVariables, TData, TError>
	| ScopedMutationOptions<TenantQueryVariables<TVariables>, TData, TError> {
	if (scope === 'tenant') {
		return buildScopedMutationOptionsForStrategy(
			tenantMutationStrategy<TApiClient, TVariables>(),
			config as TenantMutationConfig<TApiClient, TData, TVariables, TError>,
			options,
		);
	}

	return buildScopedMutationOptionsForStrategy(
		sessionMutationStrategy<TApiClient, TVariables>(scope),
		config as SessionMutationConfig<TApiClient, TData, TVariables, TError>,
		options,
	);
}
