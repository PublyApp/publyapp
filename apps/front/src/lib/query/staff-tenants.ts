import {
	createUntypedArray,
	createUntypedBoolean,
	createUntypedNumber,
	createUntypedObject,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getClientManager } from '~/lib/api-client/client-manager';
import {
	normalizeNullableFileUrl,
	toRootRelativeApiFileUrl,
} from '~/lib/api-client/resolve-api-file-url';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import {
	isPositiveSafeInteger,
	type SortOrder,
} from '~/lib/url-state/table-search-params';

import type { ApiClient } from '@org/client-ts/apiClient';
import type {
	CreateTenantAsStaffBody,
	CreateTenantAsStaffResult,
	ApiResponse,
	BulkTenantActionResult,
	FindTenantsAsStaffResponse,
	GetTenantAsStaffResult,
	GetTenantUsageAsStaffResult,
	TenantReactivatedResult,
	TenantSuspendedResult,
	UpdateTenantAsStaffBody,
	TenantAsStaffListItem,
	TenantStatus,
} from '@org/client-ts/models/index';
import {
	buildScopedMutationOptions,
	buildScopedQueryOptions,
	scopedKey,
} from '@org/shared-ts/lib/query/create-hooks';

export type StaffTenantsQueryVariables = {
	q?: string;
	status?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
	/** Archived (soft-deleted) organisations join the list; sent only when true. */
	includeDeleted?: boolean;
};

export type StaffTenantRow = {
	id: string;
	name: string;
	/** The organisation's slug, shown in « Identifiant ». */
	code: string | null;
	/** The organisation's default language ('fr' | 'en'), the « Langues » key. */
	defaultLocale: string | null;
	logoUrl: string | null;
	status: TenantStatus | null;
	usersCount: number;
	projectsCount: number;
	maxUsers: number;
	lastActivityAt: Date | null;
	createdAt: Date | null;
	timezone: string | null;
	websiteUrl: string | null;
	billingEmail: string | null;
	ownersCount: number;
	rolesCount: number;
	connectedAccountsCount: number;
	postsThisMonthCount: number;
	pendingInvitationsCount: number;
	/** Set only for an archived organisation (restorable by staff). */
	deletedAt: Date | null;
};

export type StaffTenantDetailsQueryVariables = {
	tenantId: string;
};

/** Flattened read model of GET /staff/tenants/{id}/usage (#168). */
export type StaffTenantUsage = {
	tenantId: string;
	usersActive: number;
	usersTotal: number;
	projectsCount: number;
	scheduledPublicationsCount: number;
	lastActivityAt: Date | null;
	computedAt: Date | null;
};

export type StaffTenantUpdateInput = {
	tenantId: string;
	name?: string;
	maxUsers?: number;
	logoUrl?: string | null;
	legalName?: string | null;
	description?: string | null;
	websiteUrl?: string | null;
	billingEmail?: string | null;
	supportEmail?: string | null;
	defaultLocale?: string | null;
	timezone?: string | null;
	notes?: string | null;
};

export type StaffTenantLifeCycleInput = {
	tenantId: string;
};

export type StaffTenantDetails = {
	id: string;
	name: string;
	code: string | null;
	status: string | null;
	usersCount: number;
	maxUsers: number;
	ownersCount: number;
	pendingInvitationsCount: number;
	expiringSoonInvitationsCount: number;
	rolesCount: number;
	logoUrl: string | null;
	legalName: string | null;
	description: string | null;
	websiteUrl: string | null;
	billingEmail: string | null;
	supportEmail: string | null;
	defaultLocale: string | null;
	timezone: string | null;
	notes: string | null;
	lastActivityAt: Date | null;
	createdAt: Date | null;
	updatedAt: Date | null;
};

type StaffTenantInitialUserInput = {
	email: string;
	role: 'owner' | 'member';
};

export type CreateStaffTenantInput = {
	name: string;
	maxUsers: number;
	code?: string;
	initialUsers: StaffTenantInitialUserInput[];
	/** Seed the empty "default" role for non-admin invitees. */
	seedDefaultRole?: boolean;
	logoUrl?: string;
	legalName?: string;
	description?: string;
	websiteUrl?: string;
	billingEmail?: string;
	supportEmail?: string;
	defaultLocale?: string;
	timezone?: string;
	notes?: string;
};

/** @internal Unscoped — `scopedKey('staff', …)` is the only way to build an
 * invalidation key from this; use `invalidateAllStaffTenantScopes`. */
export const STAFF_TENANTS_QUERY_KEY = ['staff-tenants'] as const;

const normalizeString = (
	value: string | null | undefined,
): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return undefined;
};

const normalizeNullableString = (
	value: string | null | undefined,
): string | null => normalizeString(value) ?? null;

const normalizeOptionalUpdateString = (
	value: string | null | undefined,
): string | null | undefined => {
	if (value === undefined || value === null) {
		return value;
	}

	const trimmed = value.trim();
	if (trimmed.length > 0) {
		return trimmed;
	}
	return null;
};

const normalizeDate = (value: Date | null | undefined): Date | null => {
	if (!(value instanceof Date) || Number.isNaN(value.valueOf())) {
		return null;
	}

	return value;
};

/** @internal Unscoped — `scopedKey('staff', …)` is the only way to build an
 * invalidation key from this; use `invalidateAllStaffTenantScopes`. */
export const STAFF_TENANT_DETAILS_QUERY_KEY = [
	'staff-tenants',
	'detail',
] as const;

/** Invalidates both the tenants list and every tenant's details entry —
 * `STAFF_TENANT_DETAILS_QUERY_KEY` nests under `STAFF_TENANTS_QUERY_KEY`, so
 * a single prefix invalidation covers both. Prefer this over hand-assembling
 * `['staff', ...STAFF_TENANTS_QUERY_KEY]` at a call site (see F19/F16). */
export const invalidateStaffTenants = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) =>
	queryClient.invalidateQueries({
		queryKey: scopedKey('staff', STAFF_TENANTS_QUERY_KEY),
	});

/** Same scope as {@link invalidateStaffTenants} (the prefix-match already
 * covers the tenants list, every tenant's details, and every child resource
 * scoped under a tenant — users/roles/invitations) — named for the child
 * resource call sites that pair a mutation with "and refresh the parent
 * tenant too". A prior name (`invalidateStaffTenantDetails`) implied a
 * narrow details-only scope it never had (r3-tenants-F9). */
export const invalidateAllStaffTenantScopes = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) =>
	queryClient.invalidateQueries({
		queryKey: scopedKey('staff', STAFF_TENANTS_QUERY_KEY),
	});

export const buildFindStaffTenantsQueryParameters = (
	variables: StaffTenantsQueryVariables,
) => {
	const base = {
		...toListQueryParameters({
			q: variables.q,
			sortId: variables.sortId,
			sortOrder: variables.sortOrder,
			size: variables.size,
			pagination: { kind: 'cursor', cursor: variables.cursor },
		}),
		status: normalizeString(variables.status),
	};
	const parameters: typeof base & { includeDeleted?: boolean } = base;
	// Sent only when true: the API hides archived organisations by default.
	if (variables.includeDeleted === true) {
		parameters.includeDeleted = true;
	}
	return parameters;
};

export const toStaffTenantRows = (
	items: TenantAsStaffListItem[] | null | undefined,
): StaffTenantRow[] => {
	const rows: StaffTenantRow[] = [];

	for (const item of items ?? []) {
		// A row with no readable name is malformed — dropped rather than shown
		// with a `'—'` placeholder a staff admin can't distinguish from a
		// legitimate value (shell-r5-F3).
		const id = normalizeString(item.id ?? undefined);
		const name = normalizeString(item.name);
		if (!id || !name) {
			continue;
		}

		rows.push({
			id,
			name,
			code: normalizeString(item.code ?? undefined) ?? null,
			defaultLocale: normalizeString(item.defaultLocale ?? undefined) ?? null,
			logoUrl: normalizeNullableFileUrl(item.logoUrl),
			status: item.status ?? null,
			usersCount: item.usersCount ?? 0,
			projectsCount: item.projectsCount ?? 0,
			maxUsers: item.maxUsers ?? 0,
			lastActivityAt: normalizeDate(item.lastActivityAt),
			createdAt: normalizeDate(item.createdAt),
			timezone: normalizeString(item.timezone ?? undefined) ?? null,
			websiteUrl: normalizeString(item.websiteUrl ?? undefined) ?? null,
			billingEmail: normalizeString(item.billingEmail ?? undefined) ?? null,
			ownersCount: item.ownersCount ?? 0,
			rolesCount: item.rolesCount ?? 0,
			connectedAccountsCount: item.connectedAccountsCount ?? 0,
			postsThisMonthCount: item.postsThisMonthCount ?? 0,
			pendingInvitationsCount: item.pendingInvitationsCount ?? 0,
			deletedAt: normalizeDate(item.deletedAt),
		});
	}

	return rows;
};

export const toStaffTenantDetails = (
	result: GetTenantAsStaffResult | null | undefined,
): StaffTenantDetails | null => {
	const id = normalizeString(result?.tenantId?.toString() ?? undefined);
	const name = normalizeString(result?.name);
	// A malformed payload (missing the required identity) is treated the same
	// as "not found" — never rendered with a `'—'` placeholder a staff admin
	// can't distinguish from a legitimate value (shell-r5-F3).
	if (!id || !name) {
		return null;
	}

	return {
		id,
		name,
		code: normalizeNullableString(result?.code),
		status: normalizeNullableString(result?.status),
		usersCount: result?.usersCount ?? 0,
		maxUsers: result?.maxUsers ?? 0,
		ownersCount: result?.ownersCount ?? 0,
		pendingInvitationsCount: result?.pendingInvitationsCount ?? 0,
		expiringSoonInvitationsCount: result?.expiringSoonInvitationsCount ?? 0,
		rolesCount: result?.rolesCount ?? 0,
		logoUrl: normalizeNullableFileUrl(result?.logoUrl),
		legalName: normalizeNullableString(result?.legalName),
		description: normalizeNullableString(result?.description),
		websiteUrl: normalizeNullableString(result?.websiteUrl),
		billingEmail: normalizeNullableString(result?.billingEmail),
		supportEmail: normalizeNullableString(result?.supportEmail),
		defaultLocale: normalizeNullableString(result?.defaultLocale),
		timezone: normalizeNullableString(result?.timezone),
		notes: normalizeNullableString(result?.notes),
		lastActivityAt: normalizeDate(result?.lastActivityAt),
		createdAt: normalizeDate(result?.createdAt),
		updatedAt: normalizeDate(result?.updatedAt),
	};
};

export const buildCreateStaffTenantBody = (
	input: CreateStaffTenantInput,
): CreateTenantAsStaffBody => {
	const body: CreateTenantAsStaffBody = {};
	const name = normalizeString(input.name);
	const rawInitialUsers = Array.isArray(input.initialUsers)
		? input.initialUsers
		: [];
	const initialUsers = rawInitialUsers
		.map((user) => ({
			email: normalizeString(user.email),
			role: user.role,
		}))
		.filter((user): user is { email: string; role: 'owner' | 'member' } =>
			Boolean(user.email),
		)
		.map((user) =>
			createUntypedObject({
				email: createUntypedString(user.email),
				role: createUntypedString(user.role),
			}),
		);

	if (name) {
		body.name = createUntypedString(name) as typeof body.name;
	}

	if (isPositiveSafeInteger(input.maxUsers)) {
		body.maxUsers = createUntypedNumber(input.maxUsers) as typeof body.maxUsers;
	}

	if (initialUsers.length > 0) {
		body.initialUsers = createUntypedArray(
			initialUsers,
		) as typeof body.initialUsers;
	}

	const code = normalizeString(input.code);
	if (code) {
		body.code = createUntypedString(code) as typeof body.code;
	}

	const legalName = normalizeString(input.legalName);
	if (legalName) {
		body.legalName = createUntypedString(legalName) as typeof body.legalName;
	}

	const logoUrl = normalizeString(input.logoUrl);
	if (logoUrl) {
		body.logoUrl = createUntypedString(
			toRootRelativeApiFileUrl(logoUrl),
		) as typeof body.logoUrl;
	}

	const description = normalizeString(input.description);
	if (description) {
		body.description = createUntypedString(
			description,
		) as typeof body.description;
	}

	const websiteUrl = normalizeString(input.websiteUrl);
	if (websiteUrl) {
		body.websiteUrl = createUntypedString(websiteUrl) as typeof body.websiteUrl;
	}

	const billingEmail = normalizeString(input.billingEmail);
	if (billingEmail) {
		body.billingEmail = createUntypedString(
			billingEmail,
		) as typeof body.billingEmail;
	}

	const supportEmail = normalizeString(input.supportEmail);
	if (supportEmail) {
		body.supportEmail = createUntypedString(
			supportEmail,
		) as typeof body.supportEmail;
	}

	const defaultLocale = normalizeString(input.defaultLocale);
	if (defaultLocale) {
		body.defaultLocale = createUntypedString(
			defaultLocale,
		) as typeof body.defaultLocale;
	}

	const timezone = normalizeString(input.timezone);
	if (timezone) {
		body.timezone = createUntypedString(timezone) as typeof body.timezone;
	}

	const notes = normalizeString(input.notes);
	if (notes) {
		body.notes = createUntypedString(notes) as typeof body.notes;
	}

	if (typeof input.seedDefaultRole === 'boolean') {
		body.seedDefaultRole = createUntypedBoolean(
			input.seedDefaultRole,
		) as typeof body.seedDefaultRole;
	}

	return body;
};

export const buildUpdateStaffTenantBody = (
	input: Omit<StaffTenantUpdateInput, 'tenantId'>,
): UpdateTenantAsStaffBody => {
	const body: UpdateTenantAsStaffBody = {};
	const name = normalizeString(input.name);
	const logoUrl = normalizeOptionalUpdateString(input.logoUrl);
	const legalName = normalizeOptionalUpdateString(input.legalName);
	const description = normalizeOptionalUpdateString(input.description);
	const websiteUrl = normalizeOptionalUpdateString(input.websiteUrl);
	const billingEmail = normalizeOptionalUpdateString(input.billingEmail);
	const supportEmail = normalizeOptionalUpdateString(input.supportEmail);
	const defaultLocale = normalizeOptionalUpdateString(input.defaultLocale);
	const timezone = normalizeOptionalUpdateString(input.timezone);
	const notes = normalizeOptionalUpdateString(input.notes);

	if (name) {
		body.name = createUntypedString(name) as typeof body.name;
	}

	if (isPositiveSafeInteger(input.maxUsers)) {
		body.maxUsers = createUntypedNumber(input.maxUsers) as typeof body.maxUsers;
	}

	if (logoUrl !== undefined) {
		body.logoUrl =
			logoUrl === null
				? null
				: (createUntypedString(
						toRootRelativeApiFileUrl(logoUrl),
					) as typeof body.logoUrl);
	}

	if (legalName !== undefined) {
		body.legalName =
			legalName === null
				? null
				: (createUntypedString(legalName) as typeof body.legalName);
	}

	if (description !== undefined) {
		body.description =
			description === null
				? null
				: (createUntypedString(description) as typeof body.description);
	}

	if (websiteUrl !== undefined) {
		body.websiteUrl =
			websiteUrl === null
				? null
				: (createUntypedString(websiteUrl) as typeof body.websiteUrl);
	}

	if (billingEmail !== undefined) {
		body.billingEmail =
			billingEmail === null
				? null
				: (createUntypedString(billingEmail) as typeof body.billingEmail);
	}

	if (supportEmail !== undefined) {
		body.supportEmail =
			supportEmail === null
				? null
				: (createUntypedString(supportEmail) as typeof body.supportEmail);
	}

	if (defaultLocale !== undefined) {
		body.defaultLocale =
			defaultLocale === null
				? null
				: (createUntypedString(defaultLocale) as typeof body.defaultLocale);
	}

	if (timezone !== undefined) {
		body.timezone =
			timezone === null
				? null
				: (createUntypedString(timezone) as typeof body.timezone);
	}

	if (notes !== undefined) {
		body.notes =
			notes === null ? null : (createUntypedString(notes) as typeof body.notes);
	}

	return body;
};

export const staffTenantsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	FindTenantsAsStaffResponse,
	StaffTenantsQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_TENANTS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.staff.tenants.get({
				queryParameters: buildFindStaffTenantsQueryParameters(variables),
			});

			if (!result) {
				throw new Error('staff tenants result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const createStaffTenantMutationOptions = buildScopedMutationOptions<
	ApiClient,
	CreateTenantAsStaffResult | undefined,
	CreateStaffTenantInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'create'],
		mutationFn: (client, variables) =>
			client.staff.tenants.post(buildCreateStaffTenantBody(variables)),
		meta: {
			successMessage: 'tenant-created-success',
			validationHandledByForm: true,
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useStaffTenantsQuery = (variables: StaffTenantsQueryVariables) =>
	useQuery({
		queryKey: staffTenantsQueryOptions.queryKey(variables),
		queryFn: () => staffTenantsQueryOptions.fetcher(variables),
	});

export const updateStaffTenantMutationOptions = buildScopedMutationOptions<
	ApiClient,
	GetTenantAsStaffResult | undefined,
	StaffTenantUpdateInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'update'],
		mutationFn: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.patch(buildUpdateStaffTenantBody(variables)),
		meta: {
			successMessage: 'tenant-updated-success',
			validationHandledByForm: true,
		},
	},
	{ clientAccessor: getClientManager() },
);

export const staffTenantDetailsQueryOptions = buildScopedQueryOptions<
	ApiClient,
	GetTenantAsStaffResult,
	StaffTenantDetailsQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_TENANT_DETAILS_QUERY_KEY],
		fetcher: async (client, variables) => {
			const result = await client.staff.tenants
				.byTenantId(variables.tenantId)
				.get();

			if (!result) {
				throw new Error('staff tenant details result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useStaffTenantDetailsQuery = (
	variables: StaffTenantDetailsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	useQuery({
		queryKey: staffTenantDetailsQueryOptions.queryKey(variables),
		queryFn: () => staffTenantDetailsQueryOptions.fetcher(variables),
		enabled: options?.enabled ?? true,
		staleTime: 30_000,
	});

export const toStaffTenantUsage = (
	result: GetTenantUsageAsStaffResult | null | undefined,
): StaffTenantUsage | null => {
	const tenantId = normalizeString(result?.tenantId?.toString() ?? undefined);
	// A malformed payload without identity is treated like "not found" so the
	// UI never renders fabricated zeroes as real metrics (shell-r5-F3 rule).
	if (!tenantId) {
		return null;
	}

	return {
		tenantId,
		usersActive: result?.usersActive ?? 0,
		usersTotal: result?.usersTotal ?? 0,
		projectsCount: result?.projectsCount ?? 0,
		scheduledPublicationsCount: result?.scheduledPublicationsCount ?? 0,
		lastActivityAt: normalizeDate(result?.lastActivityAt),
		computedAt: normalizeDate(result?.computedAt),
	};
};

export const staffTenantUsageQueryOptions = buildScopedQueryOptions<
	ApiClient,
	GetTenantUsageAsStaffResult,
	StaffTenantDetailsQueryVariables
>(
	'staff',
	{
		queryKeyFn: () => [...STAFF_TENANT_DETAILS_QUERY_KEY, 'usage'],
		fetcher: async (client, variables) => {
			const result = await client.staff.tenants
				.byTenantId(variables.tenantId)
				.usage.get();

			if (!result) {
				throw new Error('staff tenant usage result was empty');
			}

			return result;
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useStaffTenantUsageQuery = (
	variables: StaffTenantDetailsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	useQuery({
		queryKey: staffTenantUsageQueryOptions.queryKey(variables),
		queryFn: () => staffTenantUsageQueryOptions.fetcher(variables),
		enabled: options?.enabled ?? true,
	});

/**
 * A breadcrumb `entity` crumb's `query`/`select` pair for the tenant detail
 * route. Reuses `staffTenantDetailsQueryOptions` directly (the SAME query key
 * as `useStaffTenantDetailsQuery`) so TanStack Query dedupes the request — a
 * page the user navigated from (e.g. the tenants list) already caches the
 * name, and the crumb paints instantly instead of showing a skeleton.
 */
export const staffTenantCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffTenantDetailsQueryOptions.queryKey({
		tenantId: params.tenantId,
	}),
	queryFn: () =>
		staffTenantDetailsQueryOptions.fetcher({ tenantId: params.tenantId }),
});

export const selectStaffTenantCrumbName = (data: unknown): string | undefined =>
	toStaffTenantDetails(data as GetTenantAsStaffResult | null | undefined)?.name;

export const useCreateStaffTenantMutation = () =>
	useMutation(createStaffTenantMutationOptions);

export const useUpdateStaffTenantMutation = () =>
	useMutation(updateStaffTenantMutationOptions);

export const suspendStaffTenantMutationOptions = buildScopedMutationOptions<
	ApiClient,
	TenantSuspendedResult | undefined,
	StaffTenantLifeCycleInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'suspend'],
		mutationFn: (client, variables) =>
			client.staff.tenants.byTenantId(variables.tenantId).suspend.post({}),
		meta: { successMessage: 'tenant-suspended-success' },
	},
	{ clientAccessor: getClientManager() },
);

export const reactivateStaffTenantMutationOptions = buildScopedMutationOptions<
	ApiClient,
	TenantReactivatedResult | undefined,
	StaffTenantLifeCycleInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'reactivate'],
		mutationFn: (client, variables) =>
			client.staff.tenants.byTenantId(variables.tenantId).reactivate.post(),
		meta: { successMessage: 'tenant-reactivated-success' },
	},
	{ clientAccessor: getClientManager() },
);

export const deleteStaffTenantMutationOptions = buildScopedMutationOptions<
	ApiClient,
	ApiResponse | undefined,
	StaffTenantLifeCycleInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'delete'],
		mutationFn: (client, variables) =>
			client.staff.tenants.byTenantId(variables.tenantId).delete(),
		meta: { successMessage: 'tenant-deleted-success' },
	},
	{ clientAccessor: getClientManager() },
);

/** Restore an archived organisation. Errors are shown by the caller through
 * `getFailureMessage(toApiFailure(error), …)`, so the global handler stays off. */
export const restoreStaffTenantMutationOptions = buildScopedMutationOptions<
	ApiClient,
	ApiResponse | undefined,
	StaffTenantLifeCycleInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'restore'],
		mutationFn: (client, variables) =>
			client.staff.tenants.byTenantId(variables.tenantId).restore.post(),
		meta: {
			successMessage: 'tenant-restored-success',
			skipGlobalErrorHandler: true,
		},
	},
	{ clientAccessor: getClientManager() },
);

export const useRestoreStaffTenantMutation = () =>
	useMutation(restoreStaffTenantMutationOptions);

export const useSuspendStaffTenantMutation = () =>
	useMutation(suspendStaffTenantMutationOptions);

export const useReactivateStaffTenantMutation = () =>
	useMutation(reactivateStaffTenantMutationOptions);

export const useDeleteStaffTenantMutation = () =>
	useMutation(deleteStaffTenantMutationOptions);

export type BulkStaffTenantActionInput = {
	tenantIds: string[];
};

const buildBulkTenantIdsBody = (tenantIds: string[]) => ({
	tenantIds: createUntypedArray(tenantIds.map((id) => createUntypedString(id))),
});

const bulkSuspendStaffTenantsMutationOptions = buildScopedMutationOptions<
	ApiClient,
	BulkTenantActionResult | undefined,
	BulkStaffTenantActionInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'bulk-suspend'],
		mutationFn: (client, variables) =>
			client.staff.tenants.bulkSuspend.post(
				buildBulkTenantIdsBody(variables.tenantIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	},
	{ clientAccessor: getClientManager() },
);

const bulkReactivateStaffTenantsMutationOptions = buildScopedMutationOptions<
	ApiClient,
	BulkTenantActionResult | undefined,
	BulkStaffTenantActionInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'bulk-reactivate'],
		mutationFn: (client, variables) =>
			client.staff.tenants.bulkReactivate.post(
				buildBulkTenantIdsBody(variables.tenantIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	},
	{ clientAccessor: getClientManager() },
);

const bulkRestoreStaffTenantsMutationOptions = buildScopedMutationOptions<
	ApiClient,
	BulkTenantActionResult | undefined,
	BulkStaffTenantActionInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'bulk-restore'],
		mutationFn: (client, variables) =>
			client.staff.tenants.bulkRestore.post(
				buildBulkTenantIdsBody(variables.tenantIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	},
	{ clientAccessor: getClientManager() },
);

const bulkDeleteStaffTenantsMutationOptions = buildScopedMutationOptions<
	ApiClient,
	BulkTenantActionResult | undefined,
	BulkStaffTenantActionInput
>(
	'staff',
	{
		mutationKeyFn: () => [...STAFF_TENANTS_QUERY_KEY, 'bulk-delete'],
		mutationFn: (client, variables) =>
			client.staff.tenants.bulkDelete.post(
				buildBulkTenantIdsBody(variables.tenantIds),
			),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	},
	{ clientAccessor: getClientManager() },
);

export const useBulkSuspendStaffTenantsMutation = () =>
	useMutation(bulkSuspendStaffTenantsMutationOptions);

export const useBulkReactivateStaffTenantsMutation = () =>
	useMutation(bulkReactivateStaffTenantsMutationOptions);

export const useBulkRestoreStaffTenantsMutation = () =>
	useMutation(bulkRestoreStaffTenantsMutationOptions);

export const useBulkDeleteStaffTenantsMutation = () =>
	useMutation(bulkDeleteStaffTenantsMutationOptions);
