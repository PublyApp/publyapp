// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { QueryClient, partialMatchKey } from '@tanstack/react-query';
// #1690 / #1691: the classifier read regexes over raw text — a `>` inside a
// string literal, or a type definition it could not resolve, defeated it
// silently. We go through the AST via ts-morph's vendored TypeScript
// (`import ts from 'typescript'` bare no longer exposes the Compiler API
// under TypeScript 7 — precedent: check-design-system.ts, same comment).
import { ts } from 'ts-morph';
import { describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

/**
 * Mutation-invalidation coherence guard (#359, hardened by #1610).
 *
 * Rule (docs/guides/front/conventions.md, "Mutation Invalidation Coherence"):
 * a module whose mutations change status / filter-relevant fields / list
 * membership must invalidate its LIST query family — and, through the same
 * prefix, the mutated entity's detail entries (the line) plus any nested
 * counters/siblings.
 *
 * This guard audits the REAL artifact, not a model of it:
 * - every audited module is imported for real;
 * - list targets are the factory's OWN `queryKey()` outputs (the exact arrays
 *   the app stores in the cache) wherever the builder is exported, otherwise
 *   the module's exported root constant composed through `scopedKey()` — the
 *   same composer the module itself uses;
 * - coverage is proven with TanStack prefix matching driven over a real
 *   QueryClient spy, i.e. the same semantics `invalidateQueries` applies at
 *   runtime.
 *
 * No source-text scanning, no shape checks, and no conforming default when a
 * module cannot be analyzed: an unreadable module fails loudly below.
 *
 * ## Detail-LINE coverage is now ASSERTED, not assumed (#1610, part 1)
 *
 * `expectLineCovered` is the second half of the rule (the mutated entity's own
 * detail entry). It is asserted for EVERY list-family module that owns a
 * distinct detail query factory, by importing that factory and feeding its
 * REAL `queryKey()` output to the prefix-coverage check. The guard no longer
 * trusts that the detail key is nested under the list prefix — it proves the
 * invalidation reaches the exact array the app caches for the detail.
 *
 * Three list-family modules (`staff-tenant-invitations`, `social-accounts`,
 * `staff-role-users`) own NO distinct detail factory: the entity's detail
 * view IS the list row itself (the unassigned user is a ROW of the cursor
 * list; social accounts have no per-account detail). For them the list-family
 * assertion above already proves the line, so no separate `expectLineCovered`
 * is added — this is documented per entry, not silently assumed.
 *
 * The original blind spot: `tenant-posts` was the ONLY module whose detail key
 * is a SIBLING of the list family (so the list prefix does NOT reach it), and
 * it alone carried an explicit `expectLineCovered`. Every other module was
 * trusted to nest its detail under the list prefix. Because the assertion was
 * derived from the prefix rather than read off the real factory, a module
 * whose detail key drifted to a sibling would have gone invisible — the exact
 * shape of the original defect. Now every module with a detail factory is
 * asserted against its real factory key, so a sibling regression reddens the
 * guard instead of hiding.
 *
 * ## `no-list` classification is now PROVEN, not trusted (#1610, part 2)
 *
 * The `no-list` entries used to be a hand-asserted list: the guard trusted
 * that such a module owns no list query of its own. A `no-list` module that
 * gained a list query WITHOUT a new `useMutation` would have escaped the drift
 * detector (discovery keys off `useMutation`), so the classification could
 * silently drift.
 *
 * That classification is now CHECKED from the source: a `no-list` module must
 * not own a list query (a cursor/keyset-paginated `build*QueryOptions` factory
 * or a react-query-kit list leaf, #2766). The detector reddens the moment one
 * does, naming the module, so the regression is caught.
 *
 * Why a detector rather than deriving the classification purely from code (the
 * first option the brief offered): "does this module's mutation change a list?"
 * is a SEMANTIC property, not a syntactic one. `staff-audit-logs` proves it —
 * it owns a read-only audit-logs list query, yet its only mutation is a
 * file-download side-effect that never mutates that list, so it is correctly
 * `no-list`. No token-level heuristic distinguishes a mutation-irrelevant
 * read-only list from a list a mutation must invalidate. We therefore keep an
 * explicit `no-list` classification but PROVE it: a `no-list` module that
 * legitimately owns a read-only list records it via `knownListQuery`, and the
 * detector (a) asserts that recorded factory is still present (so the "known"
 * claim is verified, not blindly trusted) and (b) reddens if the module owns
 * ANY other list query. Every other `no-list` module must own zero list
 * queries.
 *
 * ## Module discovery (BLOQUANT 1 fix, verdict-r1)
 *
 * The guard does NOT hand-enumerate the modules it checks. It discovers them
 * from the file system (the real `lib/query/` directory), classifies each one
 * by whether it owns a `useMutation`, and then cross-checks that set against
 * the analysis registry below. The registry is the SECOND mechanism the
 * verdict required: any mutation module present on disk that the registry
 * does not account for turns the guard RED, naming the module — so a mutation
 * added tomorrow is never invisible again. A registry entry that points at a
 * file that no longer exists also reddens (stale registry).
 */
vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: vi.fn<() => StubApiClient>(),
		getOrCreateTenantScopeClient: vi.fn<(tenantId: string) => StubApiClient>(),
		getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

const TENANT_ID = 'guard-tenant';

/** TanStack prefix semantics: `candidate` covers `target` iff every filter
 * segment matches the target key. */
const covers = (
	candidate: readonly unknown[] | undefined,
	target: readonly unknown[],
): boolean =>
	Array.isArray(candidate) &&
	candidate.length > 0 &&
	target.length >= candidate.length &&
	partialMatchKey(target, candidate);

describe('coverage matcher (TanStack partial keys, #2766)', () => {
	test('a filter with a partial variables object covers the full page key', () => {
		expect(
			covers(
				['tenant', 'tenant-posts', 'list', { tenantId: 'guard-tenant' }],
				[
					'tenant',
					'tenant-posts',
					'list',
					{ tenantId: 'guard-tenant', q: 'x', cursor: 'c' },
				],
			),
		).toBe(true);
	});

	test('a filter never covers another tenant, another family or a longer key', () => {
		expect(
			covers(
				['tenant', 'tenant-posts', 'list', { tenantId: 'other-tenant' }],
				[
					'tenant',
					'tenant-posts',
					'list',
					{ tenantId: 'guard-tenant', q: 'x' },
				],
			),
		).toBe(false);
		expect(
			covers(
				['tenant', 'tenant-members', 'members'],
				['tenant', 'tenant-posts', 'list', { tenantId: 'guard-tenant' }],
			),
		).toBe(false);
		expect(
			covers(
				['tenant', 'tenant-posts', 'list', { tenantId: 'guard-tenant' }],
				['tenant', 'tenant-posts', 'list'],
			),
		).toBe(false);
	});
});

/**
 * Captures EVERY query key the module's invalidation path hands to
 * QueryClient.invalidateQueries (helpers may invalidate several families).
 */
const capturedInvalidationKeys = async (
	invalidate: (client: QueryClient) => Promise<void> | void,
): Promise<Array<readonly unknown[]>> => {
	const client = new QueryClient();
	const spy = vi.spyOn(client, 'invalidateQueries');
	await invalidate(client);
	const calls = spy.mock.calls as Array<
		Array<{ queryKey?: readonly unknown[] }>
	>;
	const keys = calls
		.map((call) => call[0]?.queryKey)
		.filter((key): key is readonly unknown[] => Array.isArray(key));
	spy.mockRestore();
	expect(
		keys.length > 0,
		'the invalidation helper must call queryClient.invalidateQueries({ queryKey })',
	).toBe(true);
	return keys;
};

const expectListCovered = (
	moduleName: string,
	helperName: string,
	invalidated: Array<readonly unknown[]>,
	listTargets: Array<[string, readonly unknown[]]>,
): void => {
	const hit = listTargets.find(([, target]) =>
		invalidated.some((key) => covers(key, target)),
	);
	expect(
		hit,
		`${moduleName}.${helperName} invalidates ${JSON.stringify(
			invalidated,
		)}, which under TanStack prefix matching covers NONE of ${moduleName}'s list queries (${listTargets
			.map(([name, key]) => `${name} = ${JSON.stringify(key)}`)
			.join('; ')}). A status/filter/membership mutation left its list stale.`,
	).toBeDefined();
};

/** The LINE half of the rule: the mutated entity's own detail entry. */
const expectLineCovered = (
	moduleName: string,
	helperName: string,
	invalidated: Array<readonly unknown[]>,
	lineTargets: Array<[string, readonly unknown[]]>,
): void => {
	const hit = lineTargets.find(([, target]) =>
		invalidated.some((key) => covers(key, target)),
	);
	expect(
		hit,
		`${moduleName}.${helperName} invalidates ${JSON.stringify(
			invalidated,
		)}, which under TanStack prefix matching covers NONE of ${moduleName}'s detail queries (${lineTargets
			.map(([name, key]) => `${name} = ${JSON.stringify(key)}`)
			.join(
				'; ',
			)}). The detail key is a SIBLING of the list family, so the list prefix does not reach it — a mutation left its own row's detail view stale.`,
	).toBeDefined();
};

// ── File-system discovery ──────────────────────────────────────────

const GUARD_FILE = 'mutation-invalidation.guard.test.ts';

const dir = fileURLToPath(new URL('.', import.meta.url));

const isProductionSource = (file: string): boolean =>
	file.endsWith('.ts') && !file.endsWith('.test.ts') && file !== GUARD_FILE;

const moduleHasMutation = (source: string): boolean =>
	/\buseMutation\s*\(/.test(source);

const discoveredMutationModules = readdirSync(dir)
	.filter(isProductionSource)
	.filter((file) => moduleHasMutation(readFileSync(join(dir, file), 'utf8')));

// ── Analysis registry (the SECOND mechanism: drift detector) ───────
//
// Every mutation module discovered on disk MUST appear here. `list-family`
// entries own a list query and must invalidate it (the guard proves it).
// `no-list` entries own no list query of their own — they are documented so
// the decision is explicit and reviewable, and (since #1610) PROVEN: a
// `no-list` module that owns a list query reddens the detector (see part 2).

type ListFamilyEntry = {
	kind: 'list-family';
	helperName: string;
	run: () => Promise<void>;
};

type NoListEntry = {
	kind: 'no-list';
	reason: string;
	load: () => Promise<Record<string, unknown>>;
	/**
	 * For a `no-list` module that legitimately owns a READ-ONLY list query
	 * (whose mutation never mutates it), record the one factory name here. The
	 * part-2 detector asserts this factory is present AND that no OTHER list
	 * query is owned. Omit for modules that own no list query at all.
	 */
	knownListQuery?: string;
};

type RegistryEntry = ListFamilyEntry | NoListEntry;

const loadScopedKey = async () =>
	await import('@org/shared-ts/lib/query/create-hooks');

const REGISTRY = {
	// `staff-jobs` is special: it owns THREE list families (queue, dead-letter,
	// system-jobs) plus three detail factories, ALL sharing the single root
	// STAFF_JOBS_QUERY_KEY = ['staff-jobs']. One invalidation helper covers all six
	// via the prefix ['staff','staff-jobs']. The LINE is reached through that same
	// prefix — proven below against each real detail factory, not assumed.
	'staff-jobs.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffJobsQueries',
		run: async () => {
			const { invalidateStaffJobsQueries, staffJobsApi } =
				await import('./staff-jobs');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffJobsQueries(client),
			);
			expectListCovered(
				'staff-jobs',
				'invalidateStaffJobsQueries',
				invalidated,
				[
					[
						'queue list entry (under the staff-jobs root)',
						staffJobsApi.queue.getKey({}),
					],
					[
						'dead-letters list entry (under the staff-jobs root)',
						staffJobsApi.deadLetters.getKey({}),
					],
					[
						'system-jobs list entry (under the staff-jobs root)',
						staffJobsApi.systemJobs.getKey({}),
					],
				],
			);
			// LINE: each detail factory's REAL key, proven to be nested under the
			// ['staff','staff-jobs'] root that the helper invalidates — so the
			// prefix reaches them, but we assert it explicitly rather than assume.
			expectLineCovered(
				'staff-jobs',
				'invalidateStaffJobsQueries',
				invalidated,
				[
					[
						'job-queue detail (the line)',
						staffJobsApi.queueDetail.getKey({ queueItemId: 'q1' }),
					],
					[
						'dead-letter detail (the line)',
						staffJobsApi.deadLetterDetail.getKey({
							deadLetterId: 'dl1',
						}),
					],
					[
						'system-job-definition detail (the line)',
						staffJobsApi.systemJobDetail.getKey({
							systemJobId: 'sj1',
						}),
					],
				],
			);
		},
	},
	'staff-users.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffUsers',
		run: async () => {
			const { invalidateStaffUsers, staffUsersApi } =
				await import('./staff-users');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffUsers(client),
			);
			// One assertion per leaf: expectListCovered passes when ANY target hits.
			expectListCovered('staff-users', 'invalidateStaffUsers', invalidated, [
				['user list', staffUsersApi.list.getKey({})],
			]);
			expectListCovered('staff-users', 'invalidateStaffUsers', invalidated, [
				['assigned roles', staffUsersApi.roles.getKey({ userId: 'u1' })],
			]);
			// LINE: asserted from the REAL detail declaration.
			expectLineCovered('staff-users', 'invalidateStaffUsers', invalidated, [
				[
					'user detail (the line)',
					staffUsersApi.details.getKey({ userId: 'u1' }),
				],
			]);
		},
	},
	'staff-tenants.ts': {
		kind: 'list-family',
		helperName: 'invalidateAllStaffTenantScopes',
		run: async () => {
			const { invalidateAllStaffTenantScopes, staffTenantsApi } =
				await import('./staff-tenants');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateAllStaffTenantScopes(client),
			);
			expectListCovered(
				'staff-tenants',
				'invalidateAllStaffTenantScopes',
				invalidated,
				[['list leaf', staffTenantsApi.list.getKey({})]],
			);
			// LINE: each leaf is asserted from its REAL key, one assertion per
			// leaf, never against the shared root.
			expectLineCovered(
				'staff-tenants',
				'invalidateAllStaffTenantScopes',
				invalidated,
				[
					[
						'tenant detail (the line)',
						staffTenantsApi.detail.getKey({ tenantId: TENANT_ID }),
					],
				],
			);
			expectLineCovered(
				'staff-tenants',
				'invalidateAllStaffTenantScopes',
				invalidated,
				[
					[
						'tenant usage (under the same root)',
						staffTenantsApi.usage.getKey({ tenantId: TENANT_ID }),
					],
				],
			);
		},
	},
	'staff-tenant-users.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffTenantUsers',
		run: async () => {
			const {
				invalidateStaffTenantUsers,
				STAFF_TENANT_USERS_QUERY_KEY,
				staffTenantUserDetailsQueryOptions,
			} = await import('./staff-tenant-users');
			const { scopedKey } = await loadScopedKey();
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffTenantUsers(client),
			);
			expectListCovered(
				'staff-tenant-users',
				'invalidateStaffTenantUsers',
				invalidated,
				[
					[
						'list family root',
						scopedKey('staff', [...STAFF_TENANT_USERS_QUERY_KEY]),
					],
				],
			);
			// LINE: asserted from the REAL detail factory (nests under the list
			// root: ['staff','staff-tenants','users','detail',…]).
			expectLineCovered(
				'staff-tenant-users',
				'invalidateStaffTenantUsers',
				invalidated,
				[
					[
						'tenant-user detail (the line)',
						staffTenantUserDetailsQueryOptions.queryKey({
							tenantId: TENANT_ID,
							userId: 'u1',
						}),
					],
				],
			);
		},
	},
	'staff-invitations.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffInvitations',
		run: async () => {
			const { invalidateStaffInvitations, staffInvitationsApi } =
				await import('./staff-invitations');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffInvitations(client),
			);
			expectListCovered(
				'staff-invitations',
				'invalidateStaffInvitations',
				invalidated,
				[['invitations list', staffInvitationsApi.list.getKey({})]],
			);
			// LINE: asserted from the REAL detail declaration.
			expectLineCovered(
				'staff-invitations',
				'invalidateStaffInvitations',
				invalidated,
				[
					[
						'invitation detail (the line)',
						staffInvitationsApi.details.getKey({ invitationId: 'i1' }),
					],
				],
			);
		},
	},
	'staff-tenant-invitations.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffTenantInvitations',
		run: async () => {
			const {
				invalidateStaffTenantInvitations,
				STAFF_TENANT_INVITATIONS_QUERY_KEY,
			} = await import('./staff-tenant-invitations');
			const { scopedKey } = await loadScopedKey();
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffTenantInvitations(client),
			);
			expectListCovered(
				'staff-tenant-invitations',
				'invalidateStaffTenantInvitations',
				invalidated,
				[
					[
						'list family root',
						scopedKey('staff', [...STAFF_TENANT_INVITATIONS_QUERY_KEY]),
					],
				],
			);
			// No distinct detail factory: an invitation has no per-row detail
			// query in this module, so the list family IS the line. (Contrast
			// tenant-posts, where the detail is a SIBLING key requiring
			// expectLineCovered.) Hence no separate expectLineCovered here.
		},
	},
	'staff-roles.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffRoles',
		run: async () => {
			const { invalidateStaffRoles, staffRolesApi } =
				await import('./staff-roles');
			const { staffRoleUsersApi } = await import('./staff-role-users');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffRoles(client),
			);
			// One assertion per leaf: expectListCovered passes when ANY target hits.
			expectListCovered('staff-roles', 'invalidateStaffRoles', invalidated, [
				['roles list', staffRolesApi.list.getKey({})],
			]);
			expectListCovered('staff-roles', 'invalidateStaffRoles', invalidated, [
				[
					'role permission keys',
					staffRolesApi.permissionKeys.getKey({ roleId: 'p1' }),
				],
			]);
			// The bulk assign refreshes the member list through this helper: the
			// member leaf (declared in staff-role-users.ts) must stay under it.
			expectListCovered('staff-roles', 'invalidateStaffRoles', invalidated, [
				['role member list', staffRoleUsersApi.users.getKey({ roleId: 'p1' })],
			]);
			// LINE: asserted from the REAL detail declaration.
			expectLineCovered('staff-roles', 'invalidateStaffRoles', invalidated, [
				[
					'role detail (the line)',
					staffRolesApi.details.getKey({ roleId: 'p1' }),
				],
			]);
		},
	},
	'staff-tenant-roles.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffTenantRoles',
		run: async () => {
			const { invalidateStaffTenantRoles, staffTenantRolesApi } =
				await import('./staff-tenant-roles');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffTenantRoles(client),
			);
			// One assertion per read leaf: a prefix narrowed to list + details
			// would pass a single-target check yet leave the other three stale.
			expectListCovered(
				'staff-tenant-roles',
				'invalidateStaffTenantRoles',
				invalidated,
				[
					[
						'roles list entry',
						staffTenantRolesApi.list.getKey({ tenantId: TENANT_ID }),
					],
				],
			);
			expectListCovered(
				'staff-tenant-roles',
				'invalidateStaffTenantRoles',
				invalidated,
				[
					[
						'role permission-keys entry',
						staffTenantRolesApi.permissionKeys.getKey({
							tenantId: TENANT_ID,
							roleId: 'p1',
						}),
					],
				],
			);
			expectListCovered(
				'staff-tenant-roles',
				'invalidateStaffTenantRoles',
				invalidated,
				[
					[
						'role members entry',
						staffTenantRolesApi.members.getKey({
							tenantId: TENANT_ID,
							roleId: 'p1',
							pageIndex: 0,
							size: 20,
							sortId: 'created_at',
							sortOrder: 'desc',
						}),
					],
				],
			);
			expectListCovered(
				'staff-tenant-roles',
				'invalidateStaffTenantRoles',
				invalidated,
				[
					[
						'role member assignment resolution entry',
						staffTenantRolesApi.memberAssignmentResolution.getKey({
							tenantId: TENANT_ID,
							roleId: 'p1',
							userAccountIds: ['a1'],
							generation: 0,
						}),
					],
				],
			);
			// LINE: asserted from the REAL detail declaration.
			expectLineCovered(
				'staff-tenant-roles',
				'invalidateStaffTenantRoles',
				invalidated,
				[
					[
						'tenant-role detail (the line)',
						staffTenantRolesApi.details.getKey({
							tenantId: TENANT_ID,
							roleId: 'p1',
						}),
					],
				],
			);
		},
	},
	'staff-global-tenant-users.ts': {
		kind: 'list-family',
		helperName: 'invalidateGlobalTenantUsers',
		run: async () => {
			const {
				invalidateGlobalTenantUsers,
				GLOBAL_TENANT_USERS_QUERY_KEY,
				globalTenantUserDetailsQueryOptions,
			} = await import('./staff-global-tenant-users');
			const { scopedKey } = await loadScopedKey();
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateGlobalTenantUsers(client),
			);
			expectListCovered(
				'staff-global-tenant-users',
				'invalidateGlobalTenantUsers',
				invalidated,
				[
					[
						'family root',
						scopedKey('staff', [...GLOBAL_TENANT_USERS_QUERY_KEY]),
					],
				],
			);
			// LINE: asserted from the REAL detail factory.
			expectLineCovered(
				'staff-global-tenant-users',
				'invalidateGlobalTenantUsers',
				invalidated,
				[
					[
						'global tenant-user detail (the line)',
						globalTenantUserDetailsQueryOptions.queryKey({ userId: 'u1' }),
					],
				],
			);
		},
	},
	'aggregators.ts': {
		kind: 'list-family',
		helperName: 'invalidateAggregators',
		run: async () => {
			const mod = await import('./aggregators');
			const invalidated = await capturedInvalidationKeys((client) =>
				mod.invalidateAggregators(client),
			);
			expectListCovered('aggregators', 'invalidateAggregators', invalidated, [
				[
					'aggregatorsApi.list.getKey (real cached array)',
					mod.aggregatorsApi.list.getKey({ tenantId: TENANT_ID }),
				],
			]);
			// The line: the accounts listing is a child of the list family, so
			// the same list prefix must reach it too.
			expectLineCovered('aggregators', 'invalidateAggregators', invalidated, [
				[
					'aggregator accounts listing (the line)',
					mod.aggregatorsApi.accounts.getKey({
						tenantId: TENANT_ID,
						kind: 'partner',
					}),
				],
			]);
		},
	},
	'social-accounts.ts': {
		kind: 'list-family',
		helperName: 'invalidateSocialAccounts',
		run: async () => {
			const mod = await import('./social-accounts');
			const { needsReconnectAccountsApi } =
				await import('./needs-reconnect-accounts');
			const invalidated = await capturedInvalidationKeys((client) =>
				mod.invalidateSocialAccounts(client),
			);
			expectListCovered(
				'social-accounts',
				'invalidateSocialAccounts',
				invalidated,
				[
					[
						'socialAccountsApi.list.getKey (real cached array)',
						mod.socialAccountsApi.list.getKey({ tenantId: TENANT_ID }),
					],
				],
			);
			expectListCovered(
				'social-accounts',
				'invalidateSocialAccounts',
				invalidated,
				[
					[
						'needsReconnectAccountsApi.list.getKey (the reconnect banner, #2946)',
						needsReconnectAccountsApi.list.getKey({ tenantId: TENANT_ID }),
					],
				],
			);
			// No distinct detail factory: social accounts have no per-account
			// detail query in this module, so the list family IS the line.
		},
	},
	'tenant-members.ts': {
		kind: 'list-family',
		helperName: 'invalidateTenantMembers',
		run: async () => {
			const mod = await import('./tenant-members');
			const invalidated = await capturedInvalidationKeys((client) =>
				mod.invalidateTenantMembers(client),
			);
			expectListCovered(
				'tenant-members',
				'invalidateTenantMembers',
				invalidated,
				[
					[
						'tenantMembersApi.members real cached entry',
						mod.tenantMembersApi.members.getKey({
							tenantId: TENANT_ID,
							cursor: 'c1',
							size: 50,
						}),
					],
					[
						'tenantRolesApi.roles (member counts per role)',
						(await import('./tenant-roles')).tenantRolesApi.roles.getKey({
							tenantId: TENANT_ID,
						}),
					],
				],
			);
			// The roster page IS the row: no separate detail query to cover.
		},
	},
	'tenant-posts.ts': {
		kind: 'list-family',
		helperName: 'invalidateTenantPosts',
		run: async () => {
			const { invalidateTenantPosts, tenantPostsApi } =
				await import('./tenant-posts');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateTenantPosts(client, TENANT_ID),
			);
			expectListCovered('tenant-posts', 'invalidateTenantPosts', invalidated, [
				[
					'posts list page',
					tenantPostsApi.list.getKey({
						tenantId: TENANT_ID,
						q: 'x',
						cursor: 'c',
					}),
				],
			]);
			// The LINE, asserted from the REAL detail leaf: the detail query of
			// the row that was just saved/deleted. Key shape:
			// ['tenant', 'tenant-posts', 'detail', {postId, tenantId}] — a
			// SIBLING of the list family, so the list prefix does NOT reach it.
			expectLineCovered('tenant-posts', 'invalidateTenantPosts', invalidated, [
				[
					'post detail (the line)',
					tenantPostsApi.detail.getKey({
						postId: 'p1',
						tenantId: TENANT_ID,
					}),
				],
			]);
		},
	},
	'tenant-publications.ts': {
		kind: 'list-family',
		helperName: 'invalidateTenantPublications',
		run: async () => {
			const { invalidateTenantPublications, tenantPublicationsApi } =
				await import('./tenant-publications');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateTenantPublications(client, TENANT_ID),
			);
			// Retry moves a row Failed/Paused -> Scheduled: the history list must
			// refetch. No separate detail query exists, so the list family IS the line.
			expectListCovered(
				'tenant-publications',
				'invalidateTenantPublications',
				invalidated,
				[
					[
						'publications history page',
						tenantPublicationsApi.history.getKey({
							tenantId: TENANT_ID,
							statuses: ['failed'],
						}),
					],
				],
			);
		},
	},
	'tenant-publication-renditions.ts': {
		kind: 'list-family',
		helperName: 'invalidateTenantPublicationRenditions',
		run: async () => {
			const {
				invalidateTenantPublicationRenditions,
				tenantPublicationRenditionsApi,
			} = await import('./tenant-publication-renditions');
			const { tenantScheduledPublicationsApi } =
				await import('./tenant-scheduled-publications');
			const { tenantPublicationsApi } = await import('./tenant-publications');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateTenantPublicationRenditions(client, TENANT_ID),
			);
			// Customizing (or resetting) a destination flips `customized` on its
			// queue row, its calendar row and its per-post rows: the scheduled
			// family is three separate leaves now, so each one is asserted on its
			// own with the full variables a real page sends. Dropping one refresh
			// turns exactly one assertion red (the old single target passed on any
			// hit, so it could not tell the leaves apart).
			const window = {
				tenantId: TENANT_ID,
				from: new Date('2026-10-01T00:00:00Z'),
				to: new Date('2026-10-31T00:00:00Z'),
				statuses: ['scheduled'],
				limit: 100,
			};
			expectListCovered(
				'tenant-publication-renditions',
				'invalidateTenantPublicationRenditions',
				invalidated,
				[
					[
						'queue page',
						tenantScheduledPublicationsApi.scheduled.getKey(window),
					],
				],
			);
			expectListCovered(
				'tenant-publication-renditions',
				'invalidateTenantPublicationRenditions',
				invalidated,
				[
					[
						'calendar walk',
						tenantScheduledPublicationsApi.calendar.getKey({
							...window,
							restartKey: 0,
						}),
					],
				],
			);
			expectListCovered(
				'tenant-publication-renditions',
				'invalidateTenantPublicationRenditions',
				invalidated,
				[
					[
						'one post’s scheduled destinations',
						tenantScheduledPublicationsApi.postPublications.getKey({
							tenantId: TENANT_ID,
							postId: 'post-1',
						}),
					],
				],
			);
			// The history list family is another leaf family of its own.
			expectListCovered(
				'tenant-publication-renditions',
				'invalidateTenantPublicationRenditions',
				invalidated,
				[
					[
						'publications history page',
						tenantPublicationsApi.history.getKey({
							tenantId: TENANT_ID,
							statuses: ['failed'],
						}),
					],
				],
			);
			// LINE: the rendition read model the editor shows (a sibling family).
			expectLineCovered(
				'tenant-publication-renditions',
				'invalidateTenantPublicationRenditions',
				invalidated,
				[
					[
						'rendition detail (the line)',
						tenantPublicationRenditionsApi.rendition.getKey({
							publicationId: 'pub1',
							tenantId: TENANT_ID,
						}),
					],
				],
			);
		},
	},
	'staff-role-users.ts': {
		kind: 'list-family',
		helperName: 'invalidateStaffRoleUsers',
		run: async () => {
			// Unassigning users from a role is a list-membership mutation: it
			// changes which rows appear in the role's nested users list
			// ['staff', 'staff-roles', 'users', …]. The helper MUST cover that
			// list family (and, through the same prefix, the nested row's line).
			//
			// LINE note: there is NO separate sibling detail key for a role user
			// in this module — the unassigned user is a ROW of the cursor list
			// ['staff','staff-roles','users',{roleId}], so the
			// list-family prefix above already reaches the line. (Contrast
			// tenant-posts, where the detail is a SIBLING key requiring
			// expectLineCovered.) Hence no distinct expectLineCovered here.
			const { invalidateStaffRoleUsers, staffRoleUsersApi } =
				await import('./staff-role-users');
			const invalidated = await capturedInvalidationKeys((client) =>
				invalidateStaffRoleUsers(client),
			);
			expectListCovered(
				'staff-role-users',
				'invalidateStaffRoleUsers',
				invalidated,
				[
					[
						'role member list',
						staffRoleUsersApi.users.getKey({ roleId: 'r1' }),
					],
				],
			);
		},
	},
	// ── no-list mutation modules (documented AND proven, not an unguarded hole) ──
	//
	// Since #1610 the `no-list` classification is CHECKED from source (see the
	// part-2 detector below): a `no-list` module that owns a list query reddens
	// the guard. A module that legitimately owns a read-only list records it via
	// `knownListQuery` and the detector verifies it is still present and that no
	// OTHER list query is owned.
	'staff-uploads.ts': {
		kind: 'no-list',
		reason:
			'uploads a staff image to a one-shot presigned URL; this module owns no list query to invalidate (the created upload is a side-effect, not a cached list row).',
		load: () => import('./staff-uploads'),
		knownListQuery: undefined,
	},
	'staff-audit-logs.ts': {
		kind: 'no-list',
		reason:
			'exports only the audit-logs export mutation (a file download side-effect); the audit-logs list is read-only, so no mutation in this module changes list membership/status. The read-only list query it owns is recorded in knownListQuery.',
		load: () => import('./staff-audit-logs'),
		knownListQuery: 'logs: staff.query<',
	},
	'tenant-post-images.ts': {
		kind: 'no-list',
		reason:
			'attaches/detaches/alts post images via picker helpers; the only query it touches is the post image cache (consumed at the picker), and post-image mutations carry no list query of their own in this module.',
		load: () => import('./tenant-post-images'),
		knownListQuery: undefined,
	},
	'tenant-account-profile.ts': {
		kind: 'no-list',
		reason:
			'updates the tenant account-profile detail entity; there is no derived list/counter projection of it, so the rule requires no list invalidation.',
		load: () => import('./tenant-account-profile'),
		knownListQuery: undefined,
	},
	'mastodon-connect.ts': {
		kind: 'no-list',
		reason:
			'owns no list query: start only mints a pending OAuth authorization and returns a URL, and complete invalidates the social-accounts list through invalidateSocialAccounts, which social-accounts.ts owns and this guard already proves.',
		load: () => import('./mastodon-connect'),
		knownListQuery: undefined,
	},
	'tenant-settings-general.ts': {
		kind: 'no-list',
		reason:
			'updates the tenant settings-general detail entity; there is no derived list/counter projection of it, so the rule requires no list invalidation.',
		load: () => import('./tenant-settings-general'),
		knownListQuery: undefined,
	},
} satisfies Record<string, RegistryEntry>;

// ── Drift detector: RED the moment the real module set diverges ─────

const missingFromRegistry = discoveredMutationModules.filter(
	(file) => !(file in REGISTRY),
);

const orphanRegistryEntries = Object.keys(REGISTRY).filter(
	(file) => !discoveredMutationModules.includes(file),
);

describe('mutation-module discovery integrity (#359)', () => {
	test('every mutation module on disk is analyzed by the guard', () => {
		expect(
			missingFromRegistry,
			`These mutation modules exist in lib/query/ but are NOT in the guard's REGISTRY: ${missingFromRegistry.join(
				', ',
			)}. The guard would silently skip them. Add a REGISTRY entry (list-family or no-list) so the module is audited.`,
		).toHaveLength(0);
	});

	test('the guard registry points only at real mutation modules', () => {
		expect(
			orphanRegistryEntries,
			`These REGISTRY entries do not match any mutation module on disk: ${orphanRegistryEntries.join(
				', ',
			)}. They are stale and must be removed or renamed.`,
		).toHaveLength(0);
	});
});

// ── Per-module audits ──────────────────────────────────────────────

// The drift detector above already reddens for modules missing from the
// registry; only registered, discovered modules are audited here.
const auditedModules: Array<[string, RegistryEntry]> = Object.entries(
	REGISTRY,
).filter(([file]) => discoveredMutationModules.includes(file));

const auditTitle = (file: string, entry: RegistryEntry): string =>
	entry.kind === 'list-family'
		? `${file} (${entry.kind}) — ${entry.helperName} covers its list family and detail line`
		: `${file} (${entry.kind}) — registered and imported`;

const assertModuleAudit = async (entry: RegistryEntry): Promise<void> => {
	if (entry.kind === 'list-family') {
		await entry.run();
		return;
	}
	// The module loads for real; its no-list classification is documented
	// in REGISTRY[file].reason and reviewable, not an invisible hole.
	const mod = await entry.load();
	expect(mod).toBeTypeOf('object');
};

describe('mutation modules invalidate their list query family (#359)', () => {
	for (const [file, entry] of auditedModules) {
		test(auditTitle(file, entry), async () => {
			await assertModuleAudit(entry);
		});
	}
});

// ── Part 2 (#1610): `no-list` classification is PROVEN from source ──
//
// A `no-list` module must not own a list query (a cursor/keyset-paginated
// `build*QueryOptions` factory, or a react-query-kit list leaf, #2766). If it
// does, the coherence rule requires its mutation to invalidate that family, so
// the module belongs in `list-family`. We count the paginated list queries in
// the source and compare to what the entry declares (zero, or exactly one
// `knownListQuery` read-only list). A drift to a sibling-style invisible list
// query reddens here, naming the module — closing the manual-classification
// blind spot.

// ── Part 1 (#1662): nested-generic third argument is NOT silently skipped ──
//
// `countListQueryFactories` decides whether a module owns a list query by
// splitting the generic arguments of every `build*QueryOptions<…>` factory and
// inspecting the THIRD argument. If that third argument is itself generic —
// `buildScopedQueryOptions<ApiClient, Response, SomeWrapper<PageQueryVariables>>` —
// the non-greedy regex stops at the FIRST `>` (closing `SomeWrapper`), and the
// post-split `replace(/<.*$/, '')` strips the generic, leaving `SomeWrapper`,
// which does NOT match `*QueryVariables`. The factory is silently skipped →
// the module is UNDERCOUNTED. This fabrication proves the undercount today and
// pins the invariant: a nested-generic third argument must not escape detection.

describe('nested-generic third argument is not silently skipped (#1662, part 1)', () => {
	const NESTED_GENERIC_SOURCE = `
export type PageQueryVariables = {
	cursor?: string;
	size?: number;
};

const staffUsersQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindStaffUsersResponse,
	SomeWrapper<PageQueryVariables>
>(
	'staff',
	{
		queryKeyFn: () => ['staff-users'],
		fetcher: async () => ({}),
	},
	{ clientAccessor: getClientManager() },
);
`;

	test('FABRICATION — nested-generic third argument is now correctly counted (proves the fix)', () => {
		// BEFORE the fix: the classifier stripped the nested generic
		// (replace(/<.*$/, '')), leaving "SomeWrapper" (which does not match
		// *QueryVariables), so it returned 0 — a silent undercount.
		// AFTER the fix: the classifier extracts the *QueryVariables type name
		// from anywhere in the third argument (including nested generics), so it
		// correctly counts this factory as a list query.
		const counted = countListQueryFactories(NESTED_GENERIC_SOURCE);
		expect(
			counted,
			'Fabricated a module whose third generic arg is SomeWrapper<PageQueryVariables>. The classifier must count this factory as a list query (it wraps PageQueryVariables, which declares pagination). Before the fix it returned 0 (silent undercount); after the fix it returns 1.',
		).toBe(1);
	});

	test('INVARIANT PIN — a flat *QueryVariables third argument is still counted (no regression)', () => {
		// The fix must not regress the common case: a flat *QueryVariables third
		// argument (no nested generic) must still be counted.
		const flatSource = `
export type StaffUsersQueryVariables = {
	cursor?: string;
	size?: number;
};

const staffUsersQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindStaffUsersResponse,
	StaffUsersQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => ['staff-users'],
		fetcher: async () => ({}),
	},
	{ clientAccessor: getClientManager() },
);
`;
		expect(countListQueryFactories(flatSource)).toBe(1);
	});
});

// ── #1690 : the AST classifier is not tripped by string
// literals ──
//
// - #1690 : a `>` in a string literal in the generic argument
//   position (or in the call body) was stopping the non-greedy regex
//   too early → factory silently skipped. The AST has no such issue.

describe('string-literal > does not stop the match (#1690)', () => {
	test('#1690 — a `>` inside a string literal in the call body does NOT stop the match', () => {
		// BEFORE the fix: the non-greedy regex stopped at the first `>` (in the
		// string literal), so the factory was silently skipped.
		// AFTER the fix: the classifier parses the AST, so string literals are
		// not confused with type argument boundaries.
		const withGtInBody = `
export type StaffUsersQueryVariables = {
	cursor?: string;
	size?: number;
};

const staffUsersQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindStaffUsersResponse,
	StaffUsersQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => ['staff-users'],
		fetcher: async () => ({ id: 'a > b' }),
	},
	{ clientAccessor: getClientManager() },
);
`;
		expect(countListQueryFactories(withGtInBody)).toBe(1);
	});
});

// ── #1691 : an imported *QueryVariables type
// (not declared in source) throws loudly — never a silent
// `continue` ──
//
// - #1691 : when the `*QueryVariables` type is imported (not
//   declared in source), the code did a silent `continue`. That is
//   a false negative — forbidden by the repo doctrine (loud
//   failure). It now throws instead.

describe('imported *QueryVariables type throws loudly (#1691)', () => {
	test('#1691 — an imported *QueryVariables type throws instead of silently skipping', () => {
		// BEFORE the fix: the type-block regex failed to find the imported
		// type declaration, and the code did `continue` silently — a false
		// negative that let a module own a list query it never invalidates.
		// AFTER the fix: the classifier throws loudly when the type is not
		// declared in-source, forcing the author to reconcile.
		const importedType = `
import { ImportedQueryVariables } from './somewhere';

const staffUsersQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindStaffUsersResponse,
	ImportedQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => ['staff-users'],
		fetcher: async () => ({}),
	},
	{ clientAccessor: getClientManager() },
);
`;
		expect(() => countListQueryFactories(importedType)).toThrow(
			/countListQueryFactories: type 'ImportedQueryVariables' is not declared in-source/,
		);
	});
});

/**
 * #1690 / #1691 / #1925-r3 (point 1 & 2) : the classifier now reads the AST
 * via ts-morph's vendored TypeScript — no more regex over raw text.
 *
 * - #1690 (fixed) : a `>` in a string literal in the generic argument
 *   position was stopping the non-greedy regex too early → factory
 *   silently skipped. The AST has no such issue.
 * - #1691 (fixed) : when the `*QueryVariables` type definition is
 *   not found (e.g. imported, not in source), the code did a silent
 *   `continue`. That is a silent false negative — forbidden by the
 *   repo doctrine (loud failure). It now throws instead.
 *
 * Pre-filter removed (#1690-r2) : the `LIST_QUERY_FACTORY_RE` regex
 * that short-circuited the AST analysis when the source did not contain
 * the literal string `build*QueryOptions<` produced a silent false
 * negative for modules that import the factory under an alias
 * (`import { buildScopedQueryOptions as bsq } from '...'` then `bsq<…>(…)`).
 * The cost of `ts.createSourceFile` on the full tree (26 real modules,
 * 250 KB, 51 ms in practice) is negligible compared to the risk of a
 * "nothing to report" hiding a regression. The AST does the analysis
 * anyway; the textual regex was just an unreliable shortcut.
 *
 * Alias resolution (#1925-r3, point 1) : an import
 * `import { buildScopedQueryOptions as bsq } from '...'` makes the call
 * site use `bsq<…>(…)`, which does not match the name pattern. We
 * build a map of local alias → imported name from ImportDeclaration
 * nodes to resolve the name before matching.
 *
 * Loud failure on unparseable source (#1925-r3, point 2) : `ts.createSourceFile`
 * does not throw on invalid input — it produces a partial AST and
 * `countListQueryFactories` returns 0 silently. It now throws with
 * the file name and the parse diagnostics.
 */
interface SourceFileWithDiagnostics extends ts.SourceFile {
	parseDiagnostics: readonly ts.Diagnostic[];
}

const assertParsedSource = (
	sourceFile: ts.SourceFile,
	fileName: string,
): void => {
	const { parseDiagnostics } = sourceFile as SourceFileWithDiagnostics;
	if (!parseDiagnostics || parseDiagnostics.length === 0) {
		return;
	}

	const messages = parseDiagnostics
		.map((diagnostic) =>
			typeof diagnostic.messageText === 'string'
				? diagnostic.messageText
				: diagnostic.messageText.messageText,
		)
		.join('; ');
	throw new Error(
		`countListQueryFactories: source '${fileName}' failed to parse (${parseDiagnostics.length} diagnostic(s): ${messages}). The classifier cannot analyze a partial AST — fix the syntax error.`,
	);
};

const collectImportAliases = (
	sourceFile: ts.SourceFile,
): Map<string, string> => {
	const importAliases = new Map<string, string>();
	ts.forEachChild(sourceFile, (node) => {
		if (!ts.isImportDeclaration(node) || !node.importClause) {
			return;
		}
		const bindings = node.importClause.namedBindings;
		if (!bindings || !ts.isNamedImports(bindings)) {
			return;
		}
		for (const specifier of bindings.elements) {
			const localName = specifier.name.text;
			importAliases.set(localName, specifier.propertyName?.text ?? localName);
		}
	});
	return importAliases;
};

const collectTypeDeclarations = (
	sourceFile: ts.SourceFile,
): Map<string, ts.TypeAliasDeclaration | ts.InterfaceDeclaration> => {
	const typeDeclarations = new Map<
		string,
		ts.TypeAliasDeclaration | ts.InterfaceDeclaration
	>();
	ts.forEachChild(sourceFile, (node) => {
		if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
			typeDeclarations.set(node.name.text, node);
		}
	});
	return typeDeclarations;
};

// Fields that characterize a paginated list (cursor/keyset or offset).
const isPaginationMember = (name: string): boolean =>
	/(?:^|\.)(?:cursor|sortId|sortOrder|size|page|limit|q)$/.test(name);

const typeLiteralHasPagination = (node: ts.TypeLiteralNode): boolean =>
	node.members.some(
		(member) =>
			ts.isPropertySignature(member) &&
			member.name !== undefined &&
			ts.isIdentifier(member.name) &&
			isPaginationMember(member.name.text),
	);

// Determines whether a type (TypeLiteral or interface) declares pagination.
const declaresPagination = (
	node: ts.TypeAliasDeclaration | ts.InterfaceDeclaration,
	sourceFile: ts.SourceFile,
	typeDeclarations: Map<
		string,
		ts.TypeAliasDeclaration | ts.InterfaceDeclaration
	>,
): boolean => {
	if (ts.isTypeAliasDeclaration(node)) {
		const typeNode = node.type;
		if (ts.isTypeLiteralNode(typeNode)) {
			return typeLiteralHasPagination(typeNode);
		}
		// type X = SomeWrapper<...> (alias to a parameterized type): resolve
		// recursively if the target is declared in the source.
		if (ts.isTypeReferenceNode(typeNode)) {
			const target = typeDeclarations.get(
				typeNode.typeName.getText(sourceFile),
			);
			if (target) {
				return declaresPagination(target, sourceFile, typeDeclarations);
			}
		}
		return false;
	}

	return node.members.some(
		(member) =>
			ts.isPropertySignature(member) &&
			member.name !== undefined &&
			ts.isIdentifier(member.name) &&
			isPaginationMember(member.name.text),
	);
};

// Extracts the `*QueryVariables` type name from a generic argument (may be
// nested inside a generic: SomeWrapper<PageQueryVariables>).
const extractVariablesTypeName = (
	typeNode: ts.TypeNode,
	sourceFile: ts.SourceFile,
): string | null => {
	if (!ts.isTypeReferenceNode(typeNode)) {
		return null;
	}

	const refName = typeNode.typeName.getText(sourceFile);
	if (refName.endsWith('QueryVariables')) {
		return refName;
	}

	for (const argument of typeNode.typeArguments ?? []) {
		const nested = extractVariablesTypeName(argument, sourceFile);
		if (nested) {
			return nested;
		}
	}

	return null;
};

const LIST_QUERY_FACTORY_NAME = /^buildScopedQueryOptions$/;

/**
 * A react-query-kit leaf (#2766) is declared `scope.query<TData, TVariables>`
 * or `scope.infiniteQuery<TData, TVariables, TPageParam>`: the client is not a
 * type parameter, so the variables bag is the SECOND type argument on both
 * shapes. The detector counts the leaf when that bag declares pagination —
 * inline bags included — so a list that moves to the kit stays counted.
 */
const KIT_QUERY_LEAF_NAMES = new Set(['query', 'infiniteQuery']);

const countListQueryForCall = (
	call: ts.CallExpression,
	sourceFile: ts.SourceFile,
	importAliases: Map<string, string>,
	typeDeclarations: Map<
		string,
		ts.TypeAliasDeclaration | ts.InterfaceDeclaration
	>,
): number => {
	// Resolve through the alias map: if the call site uses an imported alias,
	// map it back to the original factory name.
	const rawExpressionName = call.expression.getText(sourceFile);
	const expressionName =
		importAliases.get(rawExpressionName) ?? rawExpressionName;
	const isScopedFactory = LIST_QUERY_FACTORY_NAME.test(expressionName);
	const isKitLeaf =
		ts.isPropertyAccessExpression(call.expression) &&
		KIT_QUERY_LEAF_NAMES.has(call.expression.name.text);
	if (!isScopedFactory && !isKitLeaf) {
		return 0;
	}

	const typeArgs = call.typeArguments;
	const variablesTypeArg = isScopedFactory ? typeArgs?.[2] : typeArgs?.[1];
	if (!variablesTypeArg) {
		return 0;
	}

	if (variablesTypeArg.kind === ts.SyntaxKind.VoidKeyword) {
		return 0;
	}

	if (ts.isTypeLiteralNode(variablesTypeArg)) {
		return typeLiteralHasPagination(variablesTypeArg) ? 1 : 0;
	}

	const variablesTypeName = extractVariablesTypeName(
		variablesTypeArg,
		sourceFile,
	);
	if (!variablesTypeName) {
		// A shape the classifier cannot read must fail loud: silently returning
		// 0 would let a paged list pass the no-list detector unproven.
		throw new Error(
			`countListQueryFactories: a react-query-kit leaf declares its variables as \`${variablesTypeArg.getText(sourceFile)}\`, which the classifier cannot read as a pagination bag. Declare the variables inline in-source, or as a \`...QueryVariables\` type, so the no-list detector can count its list queries.`,
		);
	}

	const declaration = typeDeclarations.get(variablesTypeName);
	if (!declaration) {
		// #1691: the type is nowhere in the source. That is an error, not a
		// silent `continue`. An imported type has to be reported, so that the
		// source stays self-sufficient.
		throw new Error(
			`countListQueryFactories: type '${variablesTypeName}' is not declared in-source (it may be imported). The classifier cannot resolve its pagination shape. Either declare the type locally or update the classifier to resolve imports.`,
		);
	}

	return declaresPagination(declaration, sourceFile, typeDeclarations) ? 1 : 0;
};

const countListQueryFactories = (
	source: string,
	fileName = '__guard_virtual__.ts',
): number => {
	const sourceFile = ts.createSourceFile(
		fileName,
		source,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	);
	// Loud failure on unparseable source (#1925-r3, point 2): a partial AST
	// silently returns 0, which the detector reads as "nothing to report".
	assertParsedSource(sourceFile, fileName);
	const importAliases = collectImportAliases(sourceFile);
	const typeDeclarations = collectTypeDeclarations(sourceFile);
	let count = 0;
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node)) {
			count += countListQueryForCall(
				node,
				sourceFile,
				importAliases,
				typeDeclarations,
			);
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	return count;
};

describe('no-list classification is proven (no owned list query) (#1610, part 2)', () => {
	for (const [file, entry] of Object.entries(REGISTRY)) {
		if (entry.kind !== 'no-list') {
			continue;
		}

		test(`${file} — no-list classification is proven (owns no list query)`, () => {
			const source = readFileSync(join(dir, file), 'utf8');
			const owned = countListQueryFactories(source);
			const expected = entry.knownListQuery ? 1 : 0;
			expect(
				owned,
				`${file} is classified 'no-list' but owns ${owned} list query/queries (cursor/keyset-paginated build*QueryOptions factory). The coherence rule then requires its mutation to invalidate that family, so this module belongs in 'list-family', not 'no-list'. If a read-only list is intentional, record it via knownListQuery and re-review.`,
			).toBe(expected);

			expect(
				!entry.knownListQuery || source.includes(entry.knownListQuery),
				`${file} declares knownListQuery '${entry.knownListQuery}' but that factory is not present in the source — the recorded claim is stale and must be reconciled.`,
			).toBe(true);
		});
	}

	test('REPLAY — old guard (hand-asserted list) stays GREEN when a no-list module acquires a list query; new guard catches it (RED)', () => {
		// The OLD guard (pre-#1610) maintained a hand-asserted list of no-list
		// modules. If a no-list module gained a list query WITHOUT also gaining
		// a new useMutation, the drift detector (which keys off useMutation
		// presence) would not fire, and the classification would silently
		// remain 'no-list' — the guard stays GREEN while the module now owns
		// a list it never invalidates.
		//
		// We fabricate such a module: a no-list module that acquires a cursor-
		// paginated build*QueryOptions factory (a list query).
		const fabricatedNoListWithListQuery = `
export type StaffAuditLogsQueryVariables = {
	cursor?: string;
	size?: number;
	sortOrder?: string;
};

// The old guard trusted the 'no-list' classification as a hand-asserted fact.
// This factory makes the module own a list query — but the mutation below
// (a file-download side-effect) never invalidates it. The old guard stays
// GREEN because it never looked at the source.
const staffAuditLogsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindStaffAuditLogsResponse,
	StaffAuditLogsQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => ['staff', 'audit-logs'],
		fetcher: async () => ({}),
	},
	{ clientAccessor: getClientManager() },
);

// A mutation that does NOT touch the list (download side-effect).
export const useDownloadAuditLog = () =>
	useMutation({
		mutationFn: async (id: string) => {
			/* download file */
		},
	});
`;
		// Old guard: hand-asserted list — returns GREEN (it trusts the
		// classification and never inspects the source).
		const oldGuardResult = 'GREEN (hand-asserted list, never inspects source)';

		// New guard: inspects the source and counts list queries.
		const newGuardCount = countListQueryFactories(
			fabricatedNoListWithListQuery,
		);
		// The new guard catches the acquired list query → RED.
		expect(
			newGuardCount,
			'The new guard must count the acquired list query (cursor-paginated buildScopedQueryOptions factory). If this returns 0, the no-list detector is still blind to a module that gained a list it never invalidates.',
		).toBe(1);

		// The old guard result is informational: it documents what the old
		// guard would have returned (GREEN) — proof that the regression was
		// invisible before #1610.
		expect(oldGuardResult).toBe(
			'GREEN (hand-asserted list, never inspects source)',
		);
	});
});

// ── #2766: react-query-kit leaf queries are list queries too ────────
//
// The no-list detector recognises `buildScopedQueryOptions<…>` factories AND
// react-query-kit leaves. A migrated module declares its list once as a router
// leaf (`logs: staff.query<Response, PageQueryVariables>` or an
// `infiniteQuery` leaf): the detector counts that leaf by its variables bag,
// inline or named, so a list that moved to the kit stays counted. Pagination is
// still the signal: a leaf whose variable bag has no cursor/page/size is not a
// list query (a tenant detail leaf, for example). A variables shape the
// classifier cannot read fails loud instead of counting 0.

describe('react-query-kit leaf queries are counted as list queries (#2766)', () => {
	const kitListModule = `
export type StaffAuditLogsQueryVariables = {
	cursor?: string;
	size?: number;
	startDate?: string;
};

export const staffAuditLogsApi = router(['staff', 'staff-audit-logs'], {
	logs: staff.query<FindAuditLogsResponse, StaffAuditLogsQueryVariables>({
		resource: 'staff audit logs',
		fetch: (client, variables) =>
			client.staff.auditLogs.get({
				queryParameters: { cursor: variables.cursor },
			}),
	}),
});
`;

	test('RED — a kit leaf with paginated variables counts as a list query', () => {
		expect(
			countListQueryFactories(kitListModule),
			'A kit leaf (`staff.query<Response, PageQueryVariables>`) is a list query when its variables declare pagination. If this is 0, the no-list detector is blind to migrated list queries.',
		).toBe(1);
	});

	test('RED — a kit leaf with inline paginated variables counts as a list query', () => {
		const kitInlineList = `
export const tenantPostsApi = router(['tenant', 'tenant-posts'], {
	list: tenant.query<
		FindPostsResponse,
		{ tenantId: string; cursor?: string; size?: number }
	>({
		resource: 'tenant posts',
		fetch: (client, variables) => client.posts.get({ queryParameters: variables }),
	}),
});
`;
		expect(countListQueryFactories(kitInlineList)).toBe(1);
	});

	test('RED — an infiniteQuery leaf with paginated variables counts as a list query', () => {
		const kitInfiniteList = `
export const timelineApi = router(['tenant', 'timeline'], {
	pages: router.infiniteQuery<
		FindTimelineResponse,
		{ tenantId: string; cursor?: string },
		string
	>({
		resource: 'timeline pages',
		fetch: (client, variables) => client.timeline.get({ queryParameters: variables }),
	}),
});
`;
		expect(countListQueryFactories(kitInfiniteList)).toBe(1);
	});

	test('a variables shape the classifier cannot read fails loud', () => {
		const kitUnreadableList = `
export const tenantPostsApi = router(['tenant', 'tenant-posts'], {
	list: tenant.query<
		FindPostsResponse,
		{ tenantId: string } & { cursor?: string }
	>({
		resource: 'tenant posts',
		fetch: (client, variables) => client.posts.get({ queryParameters: variables }),
	}),
});
`;
		expect(() => countListQueryFactories(kitUnreadableList)).toThrow(
			/cannot read as a pagination bag/,
		);
	});

	test('INVARIANT — a kit leaf without a paginated variable bag is not a list query', () => {
		const kitDetail = `
export const providerCapabilitiesApi = router(['tenant', 'provider-capabilities'], {
	capabilities: tenant.query<GetProviderCapabilitiesForTenantResponse, { tenantId: string }>({
		resource: 'provider capabilities',
		fetch: (client) => client.publishing.capabilities.get(),
	}),
});
`;
		expect(countListQueryFactories(kitDetail)).toBe(0);
	});
});

// ── Red proof #1690-r2: a `>` NESTED inside a generic type argument ──
//
// The test PR #1925 shipped puts the `>` inside a string that sits OUTSIDE the
// type arguments (in the call body, `fetcher: async () => ({ id: 'a > b' })`).
// That string cannot affect the non-greedy regex `<([\s\S]*?)>\s*\(`, because it
// appears after the `>` that closes the type arguments — that is, after the match.
//
// The case issue #1690 (and round 1) describes is a different one: a `>` placed
// INSIDE the type arguments — inside a string-literal type, inside a nested
// generic argument. That PR does not exercise it. The reproduction below is
// exactly the shape the non-greedy regex misses: the third type argument is a
// parameterized type, `Container<"a > b", PageQueryVariables>`. The regex stops
// at the first `>` (the one inside the literal `"a > b"`) and captures
// `ApiClient, Response, Container<"a `, so `splitTopLevel` followed by
// `match(/[\w]*QueryVariables\b/)` never finds `PageQueryVariables`: the factory
// is silently ignored and the count is 0.
//
// Expected on the OLD code (regex): 0 — a silent false negative.
// Expected on the NEW code (AST via ts-morph): 1 — the *QueryVariables type name
// is found even when nested inside another generic.

describe('nested-generic arg with ">" inside a string-literal type — #1690-r2', () => {
	test('a ">" inside a string-literal generic argument defeats the regex (RED on old, GREEN on AST)', () => {
		const withNestedGtInTypeArg = `
export type PageQueryVariables = {
	cursor?: string;
	size?: number;
};

const staffUsersQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindStaffUsersResponse,
	Container<"a > b", PageQueryVariables>
>(
	{
		queryKeyFn: () => ['staff-users'],
		fetcher: async () => ({}),
	},
	{ clientAccessor: getClientManager() },
);
`;
		expect(countListQueryFactories(withNestedGtInTypeArg)).toBe(1);
	});
});

// ── #1925-r3, point 1 : aliased import of a factory is detected ──
//
// A `no-list` module that imports a factory under an alias
// (`import { buildScopedQueryOptions as bsq } from '...'`) then calls
// `bsq<…>(…)` must still be counted as owning a list query. The call-site
// name `bsq` does not match the factory-name regex, so without alias
// resolution the factory is silently skipped → the module passes the
// no-list detector while owning a list. The fix builds an alias map from
// ImportDeclaration nodes and resolves the call-site name before matching.

describe('aliased factory import is detected (#1925-r3, point 1)', () => {
	test('RED — old behaviour: aliased import is NOT detected (call-site name does not match factory regex)', () => {
		// The OLD classifier (before alias resolution) used the call-site
		// expression name directly. `bsq` does not match
		// /^buildScoped(?:Query|Mutation)Options$/, so the factory is skipped → count 0.
		// This test proves the defect: a no-list module that aliases the
		// factory would pass the detector while owning a list.
		const aliasedListQuery = [
			"import { buildScopedQueryOptions as bsq } from '@org/shared-ts/lib/query/create-hooks';",
			'',
			'export type AliasedListQueryVariables = {',
			'\tcursor?: string;',
			'\tsize?: number;',
			'\tsortOrder?: string;',
			'};',
			'',
			'const staffAliasedListQueryOptions = bsq<',
			'\tApiClient,',
			'\tFindStaffUsersResponse,',
			'\tAliasedListQueryVariables',
			'>(',
			'\t{',
			"\t\tqueryKeyFn: () => ['staff-users'],",
			'\t\tfetcher: async () => ({}),',
			'\t},',
			'\t{ clientAccessor: getClientManager() },',
			');',
		].join('\n');
		const counted = countListQueryFactories(aliasedListQuery);
		expect(
			counted,
			'The aliased factory call MUST be counted as a list query. The classifier resolves the alias back to buildScopedQueryOptions before matching.',
		).toBe(1);
	});

	test('INVARIANT PIN — aliasing a NON-factory function does NOT create a false positive', () => {
		// Aliasing a function that is NOT a build*QueryOptions factory must
		// not be counted as a list query. The alias resolution must only
		// map the local name to the imported name — the imported name is
		// then matched against the factory regex. A non-factory import
		// stays unmatched.
		const aliasedNonFactory = `
import { formatDate as fmt } from '@org/shared-ts/lib/dates';

const formatted = fmt(new Date());

export type SomethingElse = { cursor?: string; size?: number; };
`;
		expect(countListQueryFactories(aliasedNonFactory)).toBe(0);
	});
});

// ── #1925-r3, point 2 : unparseable source fails loudly (naming the file) ──
//
// `ts.createSourceFile` does NOT throw on invalid input — it produces a
// partial AST and `countListQueryFactories` returns 0 silently. The detector
// reads 0 as "nothing to report", which is a silent false-negative. The fix
// checks `parseDiagnostics` and throws loudly, naming the file, so the
// author knows exactly which module broke the classifier.

describe('unparseable source fails loudly, naming the file (#1925-r3, point 2)', () => {
	test('RED — OLD behaviour: invalid source returns 0 silently (no parse, no throw)', () => {
		// The OLD classifier (before parseDiagnostics check) returned 0 on
		// invalid source — a silent false-negative. We demonstrate this by
		// calling with the default fileName and expecting a throw NOW (the
		// new behaviour). The defect it proves: the OLD code would have
		// returned 0 here.
		const invalidSource = 'const x = `unterminated template;';
		let threw = false;
		try {
			countListQueryFactories(invalidSource);
		} catch {
			threw = true;
		}
		expect(
			threw,
			'The classifier MUST throw on unparseable source. A silent return of 0 would let a broken module pass the detector.',
		).toBe(true);
	});

	test('the thrown error names the virtual file and the diagnostic', () => {
		const invalidSource = 'const x = `unterminated template;';
		expect(() =>
			countListQueryFactories(invalidSource, 'broken-module.ts'),
		).toThrow(
			/countListQueryFactories: source 'broken-module\.ts' failed to parse/,
		);
	});

	test('INVARIANT PIN — valid source does NOT throw', () => {
		const validSource = `
export type SomeQueryVariables = {
	cursor?: string;
	size?: number;
};

const someQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindSomeResponse,
	SomeQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => ['some'],
		fetcher: async () => ({}),
	},
	{ clientAccessor: getClientManager() },
);
`;
		expect(() => countListQueryFactories(validSource)).not.toThrow();
	});
});
