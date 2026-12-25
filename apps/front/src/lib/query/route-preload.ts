import type {
	GetNextPageParamFunction,
	QueryClient,
	QueryFunction,
	QueryKey,
	QueryMeta,
} from '@tanstack/react-query';

import { logger, toLogError } from '@org/shared-ts/lib/logger';

/** A react-query-kit declaration (`router` leaf, #2766): the loader reads its
 * key, fetcher and freshness through `getFetchOptions(variables)` — the same
 * object the page's hook builds, so the two can never disagree. Erased to
 * `never` variables and an opaque result: the helper re-types the result once,
 * in `planFromDeclaration`. `getNextPageParam` is the infinite marker; a plain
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

/** One query the page renders: the declaration plus the variables it is called
 * with. `variables` is `unknown` here and typed concretely by each route's
 * spec, which returns an unannotated object literal. */
export type RouteQuerySpecEntry = {
	options: RouteQueryDeclaration;
	variables: unknown;
};

/** What one spec entry warms: the key (checked for an observer first) and the
 * call that fills the cache. */
type WarmPlan = {
	queryKey: QueryKey;
	warm: (queryClient: QueryClient, meta: QueryMeta) => Promise<void>;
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
	// The spec couples a declaration with its own variables at the call site; the
	// entry type erases the pair to `never`, so re-widen it once here — the
	// single boundary that erases it. Both directions are related, so this is a
	// legal single assertion: no `any`, no `never`.
	const { options, variables } = entry as {
		options: RouteQueryDeclaration<unknown>;
		variables: unknown;
	};
	return planFromDeclaration(options, variables);
};

/**
 * Warms every query the destination page renders, without awaiting: navigation
 * never waits for data (spec §4.2.2). A failure — a rejected fetch **or** a
 * synchronously throwing fetcher/accessor — is logged and swallowed: the page's
 * own query hook at mount is the request that reports its cause through
 * `QueryDisplay` (spec §4.2.7).
 *
 * A query that already has an observer is skipped: the page that renders it
 * owns it, and re-warming it would clobber its options/meta and turn a hover
 * into a possible logout (M3, spec §8).
 *
 * A declaration's `staleTime` is passed only when it declares one: an explicit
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
