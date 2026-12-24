import {
	type RouterMutationOptions,
	type RouterQueryOptions,
	router,
} from 'react-query-kit';
import { getClientManager } from '~/lib/api-client/client-manager';

import type { ApiClient } from '@org/client-ts/apiClient';
import type { MutationFeedbackMeta } from '@org/shared-ts/lib/mutation-feedback/types';
import { requireTenantId } from '@org/shared-ts/lib/query/create-hooks';

/**
 * The one place a `lib/query` declaration obtains an API client (#2766).
 *
 * Strategy pattern: the client a request reads through is the ONLY thing that
 * varies between scopes, so each scope is a `(variables) => ApiClient` strategy
 * (most ignore the variables) and the wrapper below is written once. `router`
 * builds the key (`[...family, leaf, variables]`), so a fetcher can only reach
 * what its variables carry.
 *
 * Why not middleware (`use`): kit middleware wraps the HOOK only —
 * `getOptions` / `getFetchOptions` (what loaders preload with) bypass it, so a
 * scope applied there would be absent from the loader path and page and
 * loader would diverge. A fetcher-level strategy applies on every path.
 */
type ScopedQueryConfig<TData, TVariables> = Omit<
	RouterQueryOptions<TData, TVariables>,
	'fetcher'
> & {
	/** Names what came back empty (transparent cause): `<resource> result was empty`. */
	resource?: string;
	/** Resolves to the payload; an empty response is a failure (`required`). */
	fetch: (
		client: ApiClient,
		variables: TVariables,
	) => Promise<TData | null | undefined>;
};

/** An empty API response is a failure, never `undefined` data (v5 rejects it). */
export const required = <TData>(
	result: TData | null | undefined,
	resource?: string,
): TData => {
	if (result === null || result === undefined) {
		throw new Error(`${resource ?? 'API'} result was empty`);
	}
	return result;
};

type ScopedMutationConfig<TData, TVariables> = Omit<
	RouterMutationOptions<TData, TVariables>,
	'mutationFn' | 'meta'
> & {
	/**
	 * How the user is told of the outcome. Required, so a forgotten or
	 * misspelled `successMessage` does not compile; `undefined` says on purpose
	 * that the caller owns the feedback.
	 */
	meta: MutationFeedbackMeta | undefined;
	/** The call a mutation makes; unlike a read, its result may be empty. */
	run: (client: ApiClient, variables: TVariables) => Promise<TData>;
};

/** What a leaf's variables default to: none, unless the scope reads them. */
type DefaultVariables<TScope> = Extract<
	unknown extends TScope ? void : TScope,
	TScope
>;

const scoped = <TScope = unknown>(
	pickClient: (variables: TScope) => ApiClient,
) => ({
	query: <TData, TVariables extends TScope = DefaultVariables<TScope>>({
		fetch,
		resource,
		...options
	}: ScopedQueryConfig<TData, TVariables>) =>
		router.query<TData, TVariables>({
			...options,
			fetcher: async (variables) =>
				required(await fetch(pickClient(variables), variables), resource),
		}),
	mutation: <TData, TVariables extends TScope = DefaultVariables<TScope>>({
		run,
		...options
	}: ScopedMutationConfig<TData, TVariables>) =>
		router.mutation<TData, TVariables>({
			...options,
			mutationFn: (variables: TVariables) =>
				run(pickClient(variables), variables),
		}),
});

/** The staff session's client (`/staff/*`, the staff `scope-auth-data`). */
export const staff = scoped(() => getClientManager().getOrCreateStaffClient());

/** The tenant-scope client (workspace picker, tenant permissions). */
export const tenantScope = scoped(() =>
	getClientManager().getOrCreateTenantScopeClient(),
);

/** The client of the tenant a leaf's `tenantId` variable names (`X-Tenant-Id`). */
export const tenant = scoped(({ tenantId }: { tenantId: string }) =>
	getClientManager().getOrCreateClient(requireTenantId(tenantId)),
);

/** The scope-neutral session client (`/auth/user-auth-data`). */
export const session = scoped(() =>
	getClientManager().getOrCreateSessionClient(),
);

declare module 'react-query-kit' {
	// A leaf whose fetcher takes variables cannot be called without them: a
	// forgotten `tenantId` is a compile error, not a key without tenant (#2766).
	interface Register {
		strictVariables: true;
	}
}
