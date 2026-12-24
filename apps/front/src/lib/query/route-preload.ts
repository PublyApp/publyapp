import type {
	GetNextPageParamFunction,
	QueryClient,
	QueryFunction,
	QueryFunctionContext,
	QueryKey,
	QueryMeta,
} from '@tanstack/react-query';

import { logger, toLogError } from '@org/shared-ts/lib/logger';

/** A `lib/query/*` factory (`buildScopedQueryOptions` shape): key builder + fetcher.
 *
 * `TVariables = never` is the ERASED form: a concrete factory's parameter is
 * only assignable to `never` under `strictFunctionTypes`, so a spec entry
 * written with concrete variables is assignable to this. The helper re-widens
 * the pair once, at its single boundary (see the assertion below). */
export type RouteQueryOptions<TVariables = never, TData = unknown> = {
	queryKey: (variables: TVariables) => QueryKey;
	fetcher: (variables: TVariables) => Promise<TData>;
	/** The freshness the page's own hook declares. Session-stable factories
	 * pass `Infinity`; without it the QueryClient default (`30_000`, router.tsx)
	 * would refetch data the page deliberately never revalidates on every hover
	 * (M2). The helper spreads it **only when defined** — passing `undefined`
	 * would overwrite that default and make every warm hover refetch (C1). */
	staleTime?: number;
};

/** An `useInfiniteQuery` page: the same factory plus the three options its
 * cache entry needs, so the loader warms the first page in the
 * `{ pages, pageParams }` shape the page's hook reads (a plain `queryClient.query`
 * would write one raw page there and corrupt the walk).
 *
 * `pageParam` is `unknown`, not the concrete `string | undefined`: the
 * extracted fetcher narrows it (`typeof pageParam === 'string' ? pageParam :
 * undefined`), and the hook keeps calling it with `string | undefined`, which
 * is allowed. `signal` is passed through so the extracted fetcher keeps the
 * page hook's abort handle. `getNextPageParam`'s parameters are `never` so a
 * concrete `(lastPage: Response[], …)` factory is assignable; the helper
 * re-types it at the one call site (see the assertion). */
export type RouteInfiniteQueryOptions<
	TVariables = never,
	TPageData = unknown,
	TPageParam = unknown,
> = {
	queryKey: (variables: TVariables) => QueryKey;
	fetcher: (
		variables: TVariables,
		pageParam: unknown,
		signal?: AbortSignal,
	) => Promise<TPageData>;
	initialPageParam: TPageParam;
	getNextPageParam: (
		lastPage: never,
		allPages: never[],
		lastPageParam: never,
		allPageParams: never[],
	) => TPageParam | undefined | null;
	staleTime?: number;
};

/** A react-query-kit declaration (`router` leaf, #2766): the loader reads its
 * key, fetcher and freshness through `getFetchOptions(variables)` — the same
 * object the page's hook builds, so the two can never disagree. Erased to
 * `never` variables and an opaque result exactly like `RouteQueryOptions`
 * (see its note): the helper re-types the result once, in
 * `planFromDeclaration`. `getNextPageParam` is the infinite marker; a plain
 * leaf carries it as `undefined`. */
type RouteQueryDeclaration<TVariables = never> = {
	getFetchOptions: (variables: TVariables) => {
		queryKey: QueryKey;
		initialPageParam?: unknown;
		getNextPageParam?: unknown;
	};
};

/** What `planFromDeclaration` reads back from `getFetchOptions`. */
type KitFetchOptions = {
	queryKey: QueryKey;
	initialPageParam?: unknown;
	getNextPageParam?: GetNextPageParamFunction<unknown, unknown>;
	queryFn?: QueryFunction<unknown, QueryKey, unknown>;
	staleTime?: number;
	gcTime?: number;
};

/** One query the page renders: the factory (or kit declaration) plus the
 * variables it is called with. `variables` is `unknown` here and typed
 * concretely by each route's spec, which returns an unannotated object
 * literal. */
export type RouteQuerySpecEntry = {
	options:
		| RouteQueryOptions
		| RouteInfiniteQueryOptions
		| RouteQueryDeclaration;
	variables: unknown;
};

/** What one spec entry warms: the key (checked for an observer first) and the
 * call that fills the cache. Strategy per entry shape (legacy factory pair or
 * kit declaration), built once so the loop below stays shape-agnostic. */
type WarmPlan = {
	queryKey: QueryKey;
	warm: (queryClient: QueryClient, meta: QueryMeta) => Promise<void>;
};

/** Only when the source declares it: an explicit `undefined` would overwrite
 * the QueryClient default and make every warm hover refetch (C1). */
const withDefinedStaleTime = <T extends object>(
	base: T,
	staleTime: number | undefined,
): T | (T & { staleTime: number }) =>
	staleTime === undefined ? base : { ...base, staleTime };

const planFromFactory = (
	options: RouteQueryOptions<unknown> | RouteInfiniteQueryOptions<unknown>,
	variables: unknown,
): WarmPlan => {
	const queryKey = options.queryKey(variables);
	const staleTime = options.staleTime;

	if ('initialPageParam' in options) {
		return {
			queryKey,
			warm: async (queryClient, meta) => {
				await queryClient.infiniteQuery(
					withDefinedStaleTime(
						{
							queryKey,
							queryFn: ({
								pageParam,
								signal,
							}: QueryFunctionContext<QueryKey, unknown>) =>
								options.fetcher(variables, pageParam, signal),
							initialPageParam: options.initialPageParam,
							// `GetNextPageParamFunction` is contravariant on the page type;
							// the entry erased it, so re-type it at the one call site.
							getNextPageParam:
								options.getNextPageParam as GetNextPageParamFunction<
									unknown,
									unknown
								>,
							meta,
						},
						staleTime,
					),
				);
			},
		};
	}

	return {
		queryKey,
		warm: async (queryClient, meta) => {
			await queryClient.query(
				withDefinedStaleTime(
					{ queryKey, queryFn: () => options.fetcher(variables), meta },
					staleTime,
				),
			);
		},
	};
};

const planFromDeclaration = (
	declaration: RouteQueryDeclaration<unknown>,
	variables: unknown,
): WarmPlan => {
	// Single re-typing boundary: the declaration is erased to `{ queryKey }`
	// (see RouteQueryDeclaration); both shapes are related, so one assertion.
	const fetchOptions = declaration.getFetchOptions(
		variables,
	) as KitFetchOptions;
	const {
		queryKey,
		queryFn,
		staleTime,
		gcTime,
		initialPageParam,
		getNextPageParam,
	} = fetchOptions;
	// Spread only what the declaration set: an explicit `undefined` would
	// overwrite the QueryClient defaults (C1).
	const settings = {
		...(staleTime !== undefined && { staleTime }),
		...(gcTime !== undefined && { gcTime }),
	};

	if (getNextPageParam !== undefined) {
		// An infinite leaf declares `getNextPageParam`: warm the first page in
		// the `{ pages, pageParams }` shape the page's hook reads. A plain
		// `queryClient.query` here would write one raw page and corrupt the walk.
		return {
			queryKey,
			warm: async (queryClient, meta) => {
				await queryClient.infiniteQuery({
					queryKey,
					queryFn,
					initialPageParam,
					getNextPageParam,
					meta,
					...settings,
				});
			},
		};
	}

	return {
		queryKey,
		warm: async (queryClient, meta) => {
			await queryClient.query({ queryKey, queryFn, meta, ...settings });
		},
	};
};

const toWarmPlan = (entry: RouteQuerySpecEntry): WarmPlan => {
	// The spec couples a factory with its own variables at the call site; the
	// entry type erases the pair to `never` (see RouteQueryOptions), so re-widen
	// it once here — the single boundary that erases it. Both directions are
	// related, so this is a legal single assertion: no `any`, no `never`.
	const { options, variables } = entry as {
		options:
			| RouteQueryOptions<unknown>
			| RouteInfiniteQueryOptions<unknown>
			| RouteQueryDeclaration<unknown>;
		variables: unknown;
	};
	if ('getFetchOptions' in options) {
		return planFromDeclaration(options, variables);
	}
	return planFromFactory(options, variables);
};

/**
 * Warms every query the destination page renders, without awaiting: navigation
 * never waits for data (spec §4.2.2). A failure — a rejected fetch **or** a
 * synchronously throwing key builder — is logged and swallowed: the page's own
 * query hook at mount is the request that reports its cause through
 * `QueryDisplay` (spec §4.2.7).
 *
 * A query that already has an observer is skipped: the page that renders it
 * owns it, and re-warming it would clobber its options/meta and turn a hover
 * into a possible logout (M3, spec §8).
 *
 * A source's `staleTime` is passed only when it declares one: an explicit
 * `staleTime: undefined` overwrites the QueryClient default in
 * `defaultQueryOptions` (C1), turning every warm hover into a refetch.
 *
 * `meta.routePreload` is advisory only: `handleAuthedQueryError` skips it only
 * while the query has no observer (spec §8). The page's observer mounts on the
 * same `Query` on click, so the click's 401 still logs out.
 */
export const preloadRouteQueries = (
	queryClient: QueryClient,
	spec: Record<string, RouteQuerySpecEntry>,
): void => {
	const meta: QueryMeta = { routePreload: true };
	const logFailure = (error: unknown): void => {
		logger.warn('[route preload] query preload failed', {
			error: toLogError(error),
		});
	};

	for (const entry of Object.values(spec)) {
		try {
			const plan = toWarmPlan(entry);

			// A mounted query is already managed by its page (M3): warming it would
			// only clobber `query.options` and could earn a 401 the page's observer
			// turns into a logout. Cold / unobserved only.
			const existing = queryClient
				.getQueryCache()
				.find({ queryKey: plan.queryKey, exact: true });
			if (existing !== undefined && existing.getObserversCount() > 0) {
				continue;
			}

			void plan.warm(queryClient, meta).catch(logFailure);
		} catch (error) {
			logFailure(error);
		}
	}
};
