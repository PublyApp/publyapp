import {
	createUntypedArray,
	createUntypedObject,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import {
	normalizeNullableFileUrl,
	toRootRelativeApiFileUrl,
} from '~/lib/api-client/resolve-api-file-url';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	AssignTenantUserCompaniesForStaffBody,
	FindTenantUserCompaniesForStaffResult,
	FindTenantsAsStaffResponse,
	TenantUserCompanyBulkActionResult,
	TenantUserDetailsForStaffResult,
	TenantUserStatus,
	UpdateTenantUserIdentityForStaffBody,
} from '@org/client-ts/models/index';
import { getUserDisplayName } from '@org/shared-ts/utils/user.utils';

import { staff } from './kit';

/**
 * Query seam for the GLOBAL (tenant-scope-free) staff tenant-user surface:
 * `/staff/tenant-users/{userId}` + `/companies`. Distinct from the
 * tenant-scoped `staff-tenant-users.ts` seam, which keys everything under a
 * `{ tenantId }` — this user's identity exists across tenants, so neither
 * the details query nor its cache keys may carry one.
 */

export type GlobalTenantUserDetailsQueryVariables = {
	userId: string;
};

export type GlobalTenantUserIdentityUpdateInput = {
	userId: string;
	firstName?: string | null;
	lastName?: string | null;
	avatarUrl?: string | null;
};

export type GlobalTenantUserCompaniesQueryVariables = {
	userId: string;
	q?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type GlobalTenantUserCompaniesLinkInput = {
	userId: string;
	tenantIds: string[];
};

export type GlobalTenantUserCompaniesBulkUnlinkInput = {
	userId: string;
	tenantIds: string[];
};

export type GlobalTenantUsersPickerQueryVariables = {
	q?: string;
	size?: number;
	/** Makes each option report whether this user is already a member. */
	linkedUserId?: string;
};

export type GlobalTenantUserDetails = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	status: string | null;
	avatarUrl: string | null;
	companyCount: number;
	createdAt: Date | null;
	updatedAt: Date | null;
	displayName: string;
};

export type GlobalTenantUserCompanyRow = {
	/** The tenant (`Tenant.Id`) — the row's entity id and bulk-action key. */
	id: string;
	name: string;
	logoUrl: string | null;
	isFullAccess: boolean;
	/** The API's answer for this viewer (comfort; the API judges): may act on this membership. */
	canBeChanged: boolean;
	status: TenantUserStatus | null;
	createdAt: Date | null;
	updatedAt: Date | null;
};

export type GlobalTenantUserBulkUnlinkSummary = {
	succeededCount: number;
	failedCount: number;
	failedItems: Array<{
		tenantId: string | null;
		error: string | null;
		translationKey: string | null;
		limit: number | null;
		tenantName: string | null;
	}>;
};

export type TenantPickerOption = {
	id: string;
	name: string;
	/** The organisation's code: what tells two organisations of the same name apart. */
	code: string | null;
	logoUrl: string | null;
	status: string | null;
	/** True when the picker's `linkedUserId` already has a membership. */
	isLinked: boolean;
};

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

const normalizeUpdateStringField = (
	value: string | null | undefined,
): string | null | undefined => {
	if (value === undefined) {
		return undefined;
	}

	if (value === null) {
		return null;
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

/**
 * Kiota's untyped request builders only accept `Untyped*` nodes, so the
 * wire-shape call site names the target type once here instead of widening
 * and re-asserting inline.
 */
const buildAssignCompaniesBody = (
	variables: GlobalTenantUserCompaniesLinkInput,
): AssignTenantUserCompaniesForStaffBody => {
	return createUntypedObject({
		tenantIds: createUntypedArray(
			variables.tenantIds.map((tenantId) => createUntypedString(tenantId)),
		),
	}) as AssignTenantUserCompaniesForStaffBody;
};

/**
 * The `staff-global-tenant-users` family (#2766): a tenant user's identity
 * exists across tenants, so neither this family's key nor its leaves carry a
 * `tenantId`.
 */
export const staffGlobalTenantUsersApi = router(
	['staff', 'staff-global-tenant-users'],
	{
		detail: staff.query<
			TenantUserDetailsForStaffResult,
			GlobalTenantUserDetailsQueryVariables
		>({
			resource: 'global tenant user details',
			fetch: (client, { userId }) =>
				client.staff.tenantUsers.byUserId(userId).get(),
		}),
		updateIdentity: staff.mutation<
			TenantUserDetailsForStaffResult | undefined,
			GlobalTenantUserIdentityUpdateInput
		>({
			run: (client, variables) => {
				const body: UpdateTenantUserIdentityForStaffBody = {};
				const firstName = normalizeUpdateStringField(variables.firstName);
				const lastName = normalizeUpdateStringField(variables.lastName);
				const avatarUrl = normalizeUpdateStringField(variables.avatarUrl);

				if (firstName !== undefined) {
					body.firstName =
						firstName === null
							? null
							: (createUntypedString(firstName) as typeof body.firstName);
				}

				if (lastName !== undefined) {
					body.lastName =
						lastName === null
							? null
							: (createUntypedString(lastName) as typeof body.lastName);
				}

				if (avatarUrl !== undefined) {
					body.avatarUrl =
						avatarUrl === null
							? null
							: (createUntypedString(
									toRootRelativeApiFileUrl(avatarUrl),
								) as typeof body.avatarUrl);
				}

				return client.staff.tenantUsers.byUserId(variables.userId).patch(body);
			},
			meta: {
				successMessage: 'tenant-user-updated-success',
				validationHandledByForm: true,
			},
		}),
		companies: staff.query<
			FindTenantUserCompaniesForStaffResult,
			GlobalTenantUserCompaniesQueryVariables
		>({
			resource: 'global tenant user companies',
			fetch: (client, variables) =>
				client.staff.tenantUsers.byUserId(variables.userId).companies.get({
					queryParameters: toListQueryParameters({
						q: variables.q,
						sortId: variables.sortId,
						sortOrder: variables.sortOrder,
						size: variables.size,
						pagination: { kind: 'cursor', cursor: variables.cursor },
					}),
				}),
		}),
		linkCompanies: staff.mutation<
			TenantUserCompanyBulkActionResult | undefined,
			GlobalTenantUserCompaniesLinkInput
		>({
			run: (client, variables) =>
				client.staff.tenantUsers
					.byUserId(variables.userId)
					.companies.post(buildAssignCompaniesBody(variables)),
			meta: {
				silentSuccess: true,
				skipGlobalErrorHandler: true,
			},
		}),
		bulkUnlink: staff.mutation<
			TenantUserCompanyBulkActionResult | undefined,
			GlobalTenantUserCompaniesBulkUnlinkInput
		>({
			run: (client, variables) =>
				client.staff.tenantUsers
					.byUserId(variables.userId)
					.companies.bulkRemove.post({
						tenantIds: createUntypedArray(
							variables.tenantIds.map((tenantId) =>
								createUntypedString(tenantId),
							),
						),
					}),
			meta: {
				silentSuccess: true,
				skipGlobalErrorHandler: true,
			},
		}),
		tenantPicker: staff.query<
			FindTenantsAsStaffResponse,
			GlobalTenantUsersPickerQueryVariables
		>({
			resource: 'tenant picker',
			fetch: (client, variables) =>
				client.staff.tenants.get({
					queryParameters: {
						...toListQueryParameters({
							q: variables.q,
							// By name, so a long list can be scanned.
							sortId: 'name',
							sortOrder: 'asc',
							pagination: { kind: 'cursor' },
							size: variables.size,
						}),
						linkedUserId: variables.linkedUserId,
					},
				}),
		}),
	},
);

/** Invalidates every global tenant-user query (details, companies, picker). */
export const invalidateGlobalTenantUsers = (queryClient: QueryClient) =>
	queryClient.invalidateQueries({
		queryKey: staffGlobalTenantUsersApi.getKey(),
	});

export const toGlobalTenantUserDetails = (
	result: TenantUserDetailsForStaffResult | null | undefined,
): GlobalTenantUserDetails | null => {
	const id = normalizeString(result?.id?.toString());
	const email = normalizeString(result?.email);

	// A malformed payload (missing the required identity) is treated the same
	// as "not found" — never rendered with a `'—'` placeholder a staff admin
	// can't distinguish from a legitimate value.
	if (!id || !email) {
		return null;
	}

	const firstName = normalizeNullableString(result?.firstName);
	const lastName = normalizeNullableString(result?.lastName);

	return {
		id,
		email,
		firstName,
		lastName,
		status: normalizeNullableString(result?.status),
		avatarUrl: normalizeNullableFileUrl(result?.avatarUrl),
		companyCount:
			typeof result?.companyCount === 'number' ? result.companyCount : 0,
		createdAt: normalizeDate(result?.createdAt),
		updatedAt: normalizeDate(result?.updatedAt),
		displayName: getUserDisplayName({ firstName, lastName, email }),
	};
};

export const toGlobalTenantUserCompanyRows = (
	items: FindTenantUserCompaniesForStaffResult['data'] | null | undefined,
): GlobalTenantUserCompanyRow[] => {
	const rows: GlobalTenantUserCompanyRow[] = [];

	for (const item of items ?? []) {
		const id = normalizeString(item.tenantId?.toString());
		const name = normalizeString(item.tenantName);

		// A company membership without its tenant identity cannot be rendered
		// or acted on — dropped rather than shown as a blank row.
		if (!id || !name) {
			continue;
		}

		rows.push({
			id,
			name,
			logoUrl: normalizeNullableFileUrl(item.tenantLogoUrl),
			isFullAccess: item.isFullAccess === true,
			canBeChanged: item.canBeChanged !== false,
			status: item.status ?? null,
			createdAt: normalizeDate(item.createdAt),
			updatedAt: normalizeDate(item.updatedAt),
		});
	}

	return rows;
};

export const toGlobalTenantUserBulkUnlinkSummary = (
	result: TenantUserCompanyBulkActionResult | null | undefined,
): GlobalTenantUserBulkUnlinkSummary => ({
	succeededCount: result?.succeededCount ?? 0,
	failedCount: result?.failedCount ?? 0,
	failedItems: (result?.failedItems ?? []).map((item) => ({
		tenantId: normalizeNullableString(item.tenantId?.toString()),
		error: normalizeNullableString(item.errorEscaped),
		translationKey: normalizeNullableString(item.translationKey),
		limit: typeof item.limit === 'number' ? item.limit : null,
		tenantName: normalizeNullableString(item.tenantName),
	})),
});

export const toTenantPickerOptions = (
	data: FindTenantsAsStaffResponse | null | undefined,
): TenantPickerOption[] => {
	const options: TenantPickerOption[] = [];

	for (const item of data?.data ?? []) {
		const id = normalizeString(item.id?.toString());
		const name = normalizeString(item.name);
		if (!id || !name) {
			continue;
		}

		options.push({
			id,
			name,
			code: normalizeNullableString(item.code),
			logoUrl: normalizeNullableFileUrl(item.logoUrl),
			status: normalizeNullableString(item.status),
			isLinked: item.isLinkedToUser === true,
		});
	}

	return options;
};

export const useGlobalTenantUserDetailsQuery = (
	variables: GlobalTenantUserDetailsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffGlobalTenantUsersApi.detail.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useUpdateGlobalTenantUserIdentityMutation = () =>
	staffGlobalTenantUsersApi.updateIdentity.useMutation();

export const useGlobalTenantUserCompaniesQuery = (
	variables: GlobalTenantUserCompaniesQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffGlobalTenantUsersApi.companies.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useLinkGlobalTenantUserCompaniesMutation = () =>
	staffGlobalTenantUsersApi.linkCompanies.useMutation();

export const useBulkUnlinkGlobalTenantUserCompaniesMutation = () =>
	staffGlobalTenantUsersApi.bulkUnlink.useMutation();

/**
 * A breadcrumb `entity` crumb's `query`/`select` pair for the global
 * tenant-user detail routes — same query key as
 * `useGlobalTenantUserDetailsQuery`, so TanStack Query dedupes and a cached
 * name paints the crumb instantly.
 */
export const globalTenantUserCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffGlobalTenantUsersApi.detail.getKey({
		userId: params.userId,
	}),
	queryFn: async () =>
		staffGlobalTenantUsersApi.detail.fetcher({
			userId: params.userId,
		}),
});

export const selectGlobalTenantUserCrumbName = (
	data: unknown,
): string | undefined =>
	toGlobalTenantUserDetails(
		data as TenantUserDetailsForStaffResult | null | undefined,
	)?.displayName;
