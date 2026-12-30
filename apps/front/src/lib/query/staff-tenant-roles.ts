import {
	createUntypedArray,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { normalizeNullableFileUrl } from '~/lib/api-client/resolve-api-file-url';
import type { EntityCrumbQuery } from '~/lib/navigation/breadcrumbs';
import {
	type PermissionGroup,
	type PermissionOption,
} from '~/lib/permissions/permission-group-columns';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import {
	flattenPermissionCatalog,
	formatModuleLabel,
} from '~/lib/query/staff-permission-format';
import {
	invalidateAllStaffTenantScopes,
	staffTenantsApi,
} from '~/lib/query/staff-tenants';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	ApiResponse,
	BulkAssignTenantRoleUsersAsStaffBody,
	BulkDeleteTenantRolesBody,
	BulkTenantRoleUserAssignActionResult,
	BulkRoleActionResult,
	CreateTenantRoleAsStaffBody,
	FindTenantRolePermissionsAsStaffResult,
	FindTenantRolesAsStaffResult,
	FindTenantRoleUsersAsStaffResult,
	GetTenantRoleByIdResponse,
	ResolveTenantRoleNamesAsStaffBody,
	ResolveTenantRoleNamesAsStaffResult,
	ResolveTenantRoleUserAssignmentsAsStaffBody,
	ResolveTenantRoleUserAssignmentsAsStaffResult,
	TenantRoleItem,
	TenantRoleUserItem,
	TenantUserStatus,
	UpdateTenantRoleAsStaffBody,
} from '@org/client-ts/models/index';
import type { TenantGetResponse } from '@org/client-ts/staff/permissions/scopes/tenant/index';
import type { MutationFeedbackMeta } from '@org/shared-ts/lib/mutation-feedback/types';
import { getUserDisplayName } from '@org/shared-ts/utils/user.utils';

import { staff } from './kit';

export type StaffTenantRolesQueryVariables = {
	tenantId: string;
	q?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
	isFullAccess?: 'true' | 'false';
};

export type CreateStaffTenantRoleInput = {
	tenantId: string;
	name: string;
	description?: string;
	icon?: string;
	tone?: string;
	permissionKeys?: string[];
};

export type UpdateStaffTenantRoleInput = {
	tenantId: string;
	roleId: string;
	name: string;
	description?: string;
	icon?: string | null;
	tone?: string | null;
};

export type DeleteStaffTenantRoleInput = {
	tenantId: string;
	roleId: string;
};

export type BulkDeleteStaffTenantRolesInput = {
	tenantId: string;
	roleIds: string[];
};

type StaffTenantRoleBulkActionFailedItem = {
	roleId: string | null;
	error: string | null;
};

export type StaffTenantRoleBulkActionSummary = {
	succeededCount: number;
	failedCount: number;
	failedItems: StaffTenantRoleBulkActionFailedItem[];
};

export type StaffTenantRoleRow = {
	id: string;
	name: string;
	description: string | null;
	icon?: string | null;
	tone?: string | null;
	isDefault: boolean;
	/** The seeded full-access system role: shown as « Système », not editable. */
	isFullAccess: boolean;
	userAccountCount: number;
	permissionsCount: number;
};

export type StaffTenantRoleDetails = {
	id: string;
	name: string;
	description: string | null;
	icon?: string | null;
	tone?: string | null;
	isDefault: boolean;
	/** The seeded full-access system role: shown as « Système », not editable. */
	isFullAccess: boolean;
	userAccountCount: number;
	createdAt: Date | null;
	updatedAt: Date | null;
};

export type StaffTenantRoleDetailsQueryVariables = {
	tenantId: string;
	roleId: string;
};

export type StaffTenantRolePermissionKeysQueryVariables = {
	tenantId: string;
	roleId: string;
};

export type StaffTenantPermissionCatalogQueryVariables = {
	language?: string;
};

type StaffTenantRolePermissionMutationVariables = {
	tenantId: string;
	roleId: string;
	permissionKey: string;
};

type StaffTenantRoleMemberMutationVariables = {
	tenantId: string;
	roleId: string;
	userAccountId: string;
};

type StaffTenantRoleBulkAssignVariables = {
	tenantId: string;
	roleId: string;
	userAccountIds: string[];
};

export type StaffTenantRoleMembersQueryVariables = {
	tenantId: string;
	roleId: string;
	q?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	pageIndex?: number;
	size?: number;
};

export type StaffTenantRoleMemberRow = {
	/** The tenant membership (`UserAccount.Id`) — matches the assign/unassign toggle route's
	 * `{user_account_id}`. Never use this to link to the member's own detail page; that route
	 * expects the global user id (`userId` below), not this one (step4b-review MAJOR 4). */
	id: string;
	/** The global `User.Id` — matches `/staff/tenants/{tenantId}/users/{userId}`. Distinct
	 * from `id` above. */
	userId: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	avatarUrl: string | null;
	status: TenantUserStatus | null;
	isFullAccess: boolean;
	otherRoles: StaffTenantRoleMemberRole[];
	joinedAt: Date | null;
	displayName: string;
};

type StaffTenantRoleMemberRole = {
	id: string;
	name: string;
};

export type StaffTenantRoleUserAssignmentResolutionQueryVariables = {
	tenantId: string;
	roleId: string;
	userAccountIds: string[];
	/**
	 * Cache-key-busting counter (step4b-rereview MAJOR 2) — deliberately NOT
	 * sent to the API; the fetcher below only ever reads `userAccountIds` for
	 * the request body. Bumping it forces a brand-new query key, so a stale
	 * in-flight fetch from a PREVIOUS generation can never contaminate the
	 * CURRENT generation's `data`/`dataUpdatedAt` — the two are entirely
	 * separate cache entries. This is why callers must bump it after every
	 * committed write rather than relying on `dataUpdatedAt` (receive time,
	 * not causally ordered with request issuance) compared against a
	 * wall-clock commit timestamp.
	 */
	generation: number;
};

/** `user_account_id` -> whether that tenant member is assigned to the
 * role, per `ResolveTenantRoleUserAssignmentsAsStaff` (#875). */
type StaffTenantRoleUserAssignmentMap = Record<string, boolean>;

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

const normalizeDate = (value: Date | null | undefined): Date | null => {
	if (!(value instanceof Date) || Number.isNaN(value.valueOf())) {
		return null;
	}

	return value;
};

const TENANT_PERMISSION_MODULE_ORDER: readonly string[] = [
	'posts',
	'media',
	'calendar',
	'channels',
	'approvals',
	'analytics',
	'members',
	'invitations',
	'roles',
	'settings',
	'billing',
	'audit_logs',
	'modules',
];

/** Known permission modules and their canonical action order. `moduleKey`
 * arrives as a plain string from the API permission key, so lookup goes
 * through Map.get and an unknown future module falls back to name comparison
 * instead of widening the literal to an open dictionary
 * (no-known-value-widening). */
const TENANT_PERMISSION_ACTION_ORDER = new Map<string, readonly string[]>([
	['posts', ['view', 'create', 'edit', 'publish', 'schedule', 'delete']],
	['media', ['view', 'upload', 'edit', 'delete']],
	['calendar', ['view', 'manage']],
	['channels', ['view', 'connect', 'manage', 'disconnect']],
	['approvals', ['request', 'review']],
	['analytics', ['view', 'export']],
	['members', ['view', 'manage', 'suspend', 'remove']],
	['invitations', ['view', 'create', 'resend', 'revoke']],
	[
		'roles',
		[
			'view',
			'create',
			'edit',
			'assign_members',
			'manage_permissions',
			'delete',
		],
	],
	['settings', ['view', 'edit']],
	['billing', ['view', 'manage']],
	['audit_logs', ['view']],
	[
		'modules',
		['access_dashboard', 'access_billing', 'access_settings', 'access_users'],
	],
]);

const getPermissionAction = (permissionKey: string): string =>
	permissionKey.slice(permissionKey.lastIndexOf('.') + 1);

const comparePermissionOptions = (
	moduleKey: string,
	left: PermissionOption,
	right: PermissionOption,
): number => {
	const actionOrder = TENANT_PERMISSION_ACTION_ORDER.get(moduleKey) ?? [];
	const leftAction = getPermissionAction(left.key);
	const rightAction = getPermissionAction(right.key);
	const leftIndex = actionOrder.indexOf(leftAction);
	const rightIndex = actionOrder.indexOf(rightAction);

	if (leftIndex >= 0 && rightIndex >= 0) {
		return leftIndex - rightIndex;
	}
	if (leftIndex >= 0) {
		return -1;
	}
	if (rightIndex >= 0) {
		return 1;
	}

	return leftAction.localeCompare(rightAction);
};

const comparePermissionGroups = (
	left: PermissionGroup,
	right: PermissionGroup,
): number => {
	const leftIndex = TENANT_PERMISSION_MODULE_ORDER.indexOf(left.moduleKey);
	const rightIndex = TENANT_PERMISSION_MODULE_ORDER.indexOf(right.moduleKey);

	if (leftIndex >= 0 && rightIndex >= 0) {
		return leftIndex - rightIndex;
	}
	if (leftIndex >= 0) {
		return -1;
	}
	if (rightIndex >= 0) {
		return 1;
	}

	return left.moduleKey.localeCompare(right.moduleKey);
};

export const buildStaffTenantPermissionCatalogOptions = (
	catalog: unknown,
): PermissionOption[] => {
	const moduleEntries: PermissionOption[] = [];

	for (const permission of flattenPermissionCatalog(catalog)) {
		const labelParts = [formatModuleLabel(permission.moduleKey)];

		if (permission.name) {
			labelParts.push(permission.name);
		}

		moduleEntries.push({
			key: permission.key,
			label:
				labelParts.length > 1
					? `${labelParts[0]} • ${labelParts[1]}`
					: permission.key,
			description: permission.description,
		});
	}

	return [...moduleEntries].sort((left, right) =>
		left.label.localeCompare(right.label),
	);
};

/** Groups the flat permission catalog by its module-key prefix (the
 * top-level dictionary key the backend returns, e.g. `Users`/`Tenants`) so
 * the create/edit-role drawers can render a checklist per module. */
export const buildStaffTenantPermissionCatalogGroups = (
	catalog: unknown,
): PermissionGroup[] => {
	const optionsByModule = new Map<string, PermissionOption[]>();

	for (const permission of flattenPermissionCatalog(catalog)) {
		const options = optionsByModule.get(permission.moduleKey) ?? [];

		options.push({
			key: permission.key,
			label: permission.name ?? permission.key,
			description: permission.description,
		});
		optionsByModule.set(permission.moduleKey, options);
	}

	const groups: PermissionGroup[] = [];

	for (const [moduleKey, options] of optionsByModule) {
		options.sort((left, right) =>
			comparePermissionOptions(moduleKey, left, right),
		);

		groups.push({
			moduleKey,
			moduleLabel: formatModuleLabel(moduleKey),
			options,
		});
	}

	return groups.sort(comparePermissionGroups);
};

export const buildFindStaffTenantRolesQueryParameters = (
	variables: Omit<StaffTenantRolesQueryVariables, 'tenantId'>,
) => ({
	...toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	isFullAccess: variables.isFullAccess,
});

const buildBulkDeleteStaffTenantRolesBody = (
	roleIds: string[],
): BulkDeleteTenantRolesBody => ({
	roleIds: createUntypedArray(
		roleIds.map((roleId) => createUntypedString(roleId)),
	) as BulkDeleteTenantRolesBody['roleIds'],
});

export const toStaffTenantRoleBulkActionSummary = (
	result: BulkRoleActionResult | null | undefined,
): StaffTenantRoleBulkActionSummary => ({
	succeededCount: result?.succeededCount ?? 0,
	failedCount: result?.failedCount ?? 0,
	failedItems: (result?.failedItems ?? []).map((item) => ({
		roleId: normalizeString(item.roleId?.toString()) ?? null,
		error: normalizeString(item.errorEscaped) ?? null,
	})),
});

export const buildCreateStaffTenantRoleBody = (
	input: Omit<CreateStaffTenantRoleInput, 'tenantId'>,
): CreateTenantRoleAsStaffBody => {
	const body: CreateTenantRoleAsStaffBody = {};
	const description = normalizeString(input.description);
	const icon = normalizeString(input.icon);
	const tone = normalizeString(input.tone);

	body.name = createUntypedString(input.name) as typeof body.name;

	if (description) {
		body.description = createUntypedString(
			description,
		) as typeof body.description;
	}
	if (icon) {
		body.icon = createUntypedString(icon) as typeof body.icon;
	}
	if (tone) {
		body.tone = createUntypedString(tone) as typeof body.tone;
	}

	const permissionKeys = (input.permissionKeys ?? [])
		.map((key) => normalizeString(key))
		.filter((key): key is string => key !== undefined);

	if (permissionKeys.length > 0) {
		body.permissionKeys = createUntypedArray(
			permissionKeys.map((key) => createUntypedString(key)),
		) as typeof body.permissionKeys;
	}

	return body;
};

export const buildUpdateStaffTenantRoleBody = (
	input: Omit<UpdateStaffTenantRoleInput, 'tenantId' | 'roleId'>,
): UpdateTenantRoleAsStaffBody => {
	const body: UpdateTenantRoleAsStaffBody = {};
	const description = normalizeString(input.description);
	const icon = normalizeString(input.icon);
	const tone = normalizeString(input.tone);

	body.name = createUntypedString(input.name.trim()) as typeof body.name;

	if (description !== undefined) {
		body.description = createUntypedString(
			description,
		) as typeof body.description;
	} else if (input.description !== undefined) {
		body.description = null;
	}
	if (icon) {
		body.icon = createUntypedString(icon) as typeof body.icon;
	} else if (input.icon !== undefined) {
		body.icon = null;
	}
	if (tone) {
		body.tone = createUntypedString(tone) as typeof body.tone;
	} else if (input.tone !== undefined) {
		body.tone = null;
	}

	return body;
};

export const toStaffTenantRoleRows = (
	items: TenantRoleItem[] | null | undefined,
): StaffTenantRoleRow[] => {
	const rows: StaffTenantRoleRow[] = [];

	for (const item of items ?? []) {
		// A row with no readable name is malformed — dropped rather than shown
		// with a `'—'` placeholder a staff admin can't distinguish from a
		// legitimate value (shell-r5-F3).
		const id = normalizeString(item.id?.toString());
		const name = normalizeString(item.name);
		if (!id || !name) {
			continue;
		}

		rows.push({
			id,
			name,
			description: normalizeNullableString(item.description),
			icon: normalizeNullableString(item.icon),
			tone: normalizeNullableString(item.tone),
			isDefault: item.isDefault === true,
			isFullAccess: item.isFullAccess === true,
			userAccountCount: item.userAccountCount ?? 0,
			permissionsCount: item.permissionsCount ?? 0,
		});
	}

	return rows;
};

export const toStaffTenantRoleDetails = (
	result: GetTenantRoleByIdResponse | null | undefined,
): StaffTenantRoleDetails | null => {
	const role = result?.role;
	const id = normalizeString(role?.id?.toString());
	const name = normalizeString(role?.name);

	// A malformed payload (missing the required identity) is treated the same
	// as "not found" — never rendered with a `'—'` placeholder a staff admin
	// can't distinguish from a legitimate value (shell-r5-F3).
	if (!id || !name) {
		return null;
	}

	return {
		id,
		name,
		description: normalizeNullableString(role?.description),
		icon: normalizeNullableString(role?.icon),
		tone: normalizeNullableString(role?.tone),
		isDefault: role?.isDefault === true,
		isFullAccess: role?.isFullAccess === true,
		userAccountCount: role?.userAccountCount ?? 0,
		createdAt: normalizeDate(role?.createdAt),
		updatedAt: normalizeDate(role?.updatedAt),
	};
};

export const toStaffTenantRolePermissionKeys = (
	result: FindTenantRolePermissionsAsStaffResult | null | undefined,
): string[] => {
	const normalizedKeys: string[] = [];
	const seenKeys = new Set<string>();

	for (const permissionKey of result?.permissionKeys ?? []) {
		const normalizedKey = normalizeString(permissionKey);
		if (!normalizedKey || seenKeys.has(normalizedKey)) {
			continue;
		}

		normalizedKeys.push(normalizedKey);
		seenKeys.add(normalizedKey);
	}

	return [...normalizedKeys].sort((left, right) => left.localeCompare(right));
};

export const buildFindStaffTenantRoleMembersQueryParameters = (
	variables: Omit<StaffTenantRoleMembersQueryVariables, 'tenantId' | 'roleId'>,
) =>
	toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'page', pageIndex: variables.pageIndex },
	});

export const toStaffTenantRoleMemberRows = (
	items: TenantRoleUserItem[] | null | undefined,
): StaffTenantRoleMemberRow[] => {
	const rows: StaffTenantRoleMemberRow[] = [];

	for (const item of items ?? []) {
		// Email is the required fallback identity `getUserDisplayName` falls
		// back to — dropped rather than shown with a `'—'` placeholder a staff
		// admin can't distinguish from a legitimate value (shell-r5-F3). A row
		// missing either id is equally malformed — dropped rather than silently
		// linking to the wrong identity domain (step4b-review MAJOR 4).
		const id = normalizeString(item.id?.toString());
		const userId = normalizeString(item.userId?.toString());
		const email = normalizeString(item.email);
		if (!id || !userId || !email) {
			continue;
		}

		const firstName = normalizeNullableString(item.firstName);
		const lastName = normalizeNullableString(item.lastName);
		const otherRoles: StaffTenantRoleMemberRole[] = [];
		for (const role of item.otherRoles ?? []) {
			const roleId = normalizeString(role.id?.toString());
			const roleName = normalizeString(role.name);
			if (!roleId || !roleName) {
				continue;
			}

			otherRoles.push({ id: roleId, name: roleName });
		}

		rows.push({
			id,
			userId,
			email,
			firstName,
			lastName,
			avatarUrl: normalizeNullableFileUrl(item.avatarUrl),
			status: item.status ?? null,
			isFullAccess: item.isFullAccess === true,
			otherRoles,
			joinedAt: normalizeDate(item.joinedAt),
			displayName: getUserDisplayName({ firstName, lastName, email }),
		});
	}

	return rows;
};

export const buildResolveStaffTenantRoleMemberAssignmentsBody = (
	userAccountIds: string[],
): ResolveTenantRoleUserAssignmentsAsStaffBody => ({
	userAccountIds: createUntypedArray(
		userAccountIds.map((userAccountId) => createUntypedString(userAccountId)),
	) as ResolveTenantRoleUserAssignmentsAsStaffBody['userAccountIds'],
});

export const toStaffTenantRoleMemberAssignmentMap = (
	result: ResolveTenantRoleUserAssignmentsAsStaffResult | null | undefined,
) => {
	const map: StaffTenantRoleUserAssignmentMap = {};

	for (const assignment of result?.assignments ?? []) {
		const userAccountId = normalizeString(assignment.userAccountId?.toString());
		if (!userAccountId) {
			continue;
		}

		map[userAccountId] = assignment.isAssigned === true;
	}

	return map;
};

/**
 * The `staff-tenant-roles` family (#2766): the roles list, one role's details,
 * permission keys, members and assignment resolution, plus every role write.
 * The prefix is built on `staffTenantsApi.getKey()` plus `roles` on purpose:
 * `invalidateAllStaffTenantScopes` (staff-tenants.ts) refreshes tenant-role
 * queries through the `staff-tenants` prefix, so a hand-spelled root could
 * drift and silently stop refreshing them after a role or member write.
 */
const STAFF_TENANT_ROLES_PREFIX = [...staffTenantsApi.getKey(), 'roles'];
export const staffTenantRolesApi = router(STAFF_TENANT_ROLES_PREFIX, {
	list: staff.query<
		FindTenantRolesAsStaffResult,
		StaffTenantRolesQueryVariables
	>({
		resource: 'staff tenant roles',
		fetch: (client, variables) =>
			client.staff.tenants.byTenantId(variables.tenantId).roles.get({
				queryParameters: buildFindStaffTenantRolesQueryParameters(variables),
			}),
	}),
	details: staff.query<
		GetTenantRoleByIdResponse,
		StaffTenantRoleDetailsQueryVariables
	>({
		resource: 'staff tenant role details',
		fetch: (client, { tenantId, roleId }) =>
			client.staff.tenants.byTenantId(tenantId).roles.byRoleId(roleId).get(),
	}),
	permissionKeys: staff.query<
		FindTenantRolePermissionsAsStaffResult,
		StaffTenantRolePermissionKeysQueryVariables
	>({
		resource: 'staff tenant role permission keys',
		fetch: (client, { tenantId, roleId }) =>
			client.staff.tenants
				.byTenantId(tenantId)
				.roles.byRoleId(roleId)
				.permissions.get(),
	}),
	/** Offset pagination (page/limit), not cursor — mirrors
	 * `FindStaffRoleUsers` (the staff-roles precedent this endpoint was
	 * intentionally modeled on). */
	members: staff.query<
		FindTenantRoleUsersAsStaffResult,
		StaffTenantRoleMembersQueryVariables
	>({
		resource: 'tenant role members',
		fetch: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.roles.byRoleId(variables.roleId)
				.users.get({
					queryParameters:
						buildFindStaffTenantRoleMembersQueryParameters(variables),
				}),
	}),
	/** Batch "is assigned" read backing the Assign-members drawer's
	 * already-assigned state (#875's resolve endpoint). A query (not a
	 * mutation) even though the wire call is a POST — it is a read. */
	memberAssignmentResolution: staff.query<
		ResolveTenantRoleUserAssignmentsAsStaffResult,
		StaffTenantRoleUserAssignmentResolutionQueryVariables
	>({
		resource: 'tenant role member assignment resolution',
		fetch: (client, { tenantId, roleId, userAccountIds }) =>
			client.staff.tenants
				.byTenantId(tenantId)
				.roles.byRoleId(roleId)
				.users.assignmentResolution.post(
					buildResolveStaffTenantRoleMemberAssignmentsBody(userAccountIds),
				),
	}),
	create: staff.mutation<
		GetTenantRoleByIdResponse | undefined,
		CreateStaffTenantRoleInput
	>({
		run: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.roles.post(buildCreateStaffTenantRoleBody(variables)),
		meta: {
			silentSuccess: true,
			skipGlobalErrorHandler: true,
			validationHandledByForm: true,
		},
	}),
	update: staff.mutation<
		GetTenantRoleByIdResponse | undefined,
		UpdateStaffTenantRoleInput
	>({
		run: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.roles.byRoleId(variables.roleId)
				.patch(buildUpdateStaffTenantRoleBody(variables)),
		meta: {
			silentSuccess: true,
			skipGlobalErrorHandler: true,
			validationHandledByForm: true,
		},
	}),
	remove: staff.mutation<ApiResponse | undefined, DeleteStaffTenantRoleInput>({
		run: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.roles.byRoleId(variables.roleId)
				.delete(),
		meta: { successMessage: 'role-deleted-successfully' },
	}),
	bulkRemove: staff.mutation<
		BulkRoleActionResult | undefined,
		BulkDeleteStaffTenantRolesInput
	>({
		run: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.roles.bulkDelete.post(
					buildBulkDeleteStaffTenantRolesBody(variables.roleIds),
				),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	assignPermission: staff.mutation<
		void,
		StaffTenantRolePermissionMutationVariables
	>({
		run: (client, { tenantId, roleId, permissionKey }) =>
			client.staff.tenants
				.byTenantId(tenantId)
				.roles.byRoleId(roleId)
				.permissions.byPermissionKey(permissionKey)
				.post(),
		meta: { successMessage: 'permission-assigned-success' },
	}),
	unassignPermission: staff.mutation<
		void,
		StaffTenantRolePermissionMutationVariables
	>({
		run: (client, { tenantId, roleId, permissionKey }) =>
			client.staff.tenants
				.byTenantId(tenantId)
				.roles.byRoleId(roleId)
				.permissions.byPermissionKey(permissionKey)
				.delete(),
		meta: { successMessage: 'permission-unassigned-success' },
	}),
	/** The add panel's one write: many members in one call, refusals per member. */
	bulkAssignMembers: staff.mutation<
		BulkTenantRoleUserAssignActionResult | undefined,
		StaffTenantRoleBulkAssignVariables
	>({
		run: (client, { tenantId, roleId, userAccountIds }) =>
			client.staff.tenants
				.byTenantId(tenantId)
				.roles.byRoleId(roleId)
				.users.assign.post({
					userAccountIds: createUntypedArray(
						userAccountIds.map((id) => createUntypedString(id)),
					) as BulkAssignTenantRoleUsersAsStaffBody['userAccountIds'],
				}),
		meta: { silentSuccess: true, skipGlobalErrorHandler: true },
	}),
	/** Idempotent per-member removal: DELETE `/staff/tenants/{tenantId}/roles/{roleId}/users/{user_account_id}`. */
	unassignMember: staff.mutation<void, StaffTenantRoleMemberMutationVariables>({
		run: (client, { tenantId, roleId, userAccountId }) =>
			client.staff.tenants
				.byTenantId(tenantId)
				.roles.byRoleId(roleId)
				.users.byUser_account_id(userAccountId)
				.delete(),
		meta: { successMessage: 'role-member-unassigned-success' },
	}),
	resolveNames: staff.mutation<
		ResolveTenantRoleNamesAsStaffResult | undefined,
		ResolveTenantRoleNamesInput
	>({
		run: (client, variables) =>
			client.staff.tenants
				.byTenantId(variables.tenantId)
				.roles.resolveNames.post({
					names: createUntypedArray(
						variables.names.map((name) => createUntypedString(name)),
					),
				} as ResolveTenantRoleNamesAsStaffBody),
		meta: {
			silentSuccess: true,
			skipGlobalErrorHandler: true,
			validationHandledByForm: true,
		},
	}),
});

/** Invalidates the roles list, every role's details, permission keys, members
 * and assignment resolution — all nest under the family root, so a
 * single prefix invalidation covers every one. The permission catalog is a
 * separate family and stays untouched. */
export const invalidateStaffTenantRoles = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) =>
	queryClient.invalidateQueries({
		queryKey: staffTenantRolesApi.getKey(),
	});

/** The staff permission catalog is its own family, not a tenant-role query:
 * role invalidations must not refetch it. */
export const staffTenantPermissionCatalogApi = router(
	['staff', 'tenant-permissions'],
	{
		catalog: staff.query<
			TenantGetResponse,
			StaffTenantPermissionCatalogQueryVariables
		>({
			resource: 'staff tenant permission catalog',
			fetch: (client, variables) =>
				client.staff.permissions.scopes.tenant.get({
					queryParameters: { language: variables.language },
				}),
		}),
	},
);

export const getStaffTenantRolePermissionKeysCacheSnapshot = (
	queryClient: QueryClient,
	variables: StaffTenantRolePermissionKeysQueryVariables,
): { permissionKeys: string[]; revision: number } | null => {
	const queryState =
		queryClient.getQueryState<FindTenantRolePermissionsAsStaffResult>(
			staffTenantRolesApi.permissionKeys.getKey(variables),
		);

	if (!queryState?.data) {
		return null;
	}

	return {
		permissionKeys: toStaffTenantRolePermissionKeys(queryState.data),
		revision: queryState.dataUpdateCount,
	};
};

export type ResolveTenantRoleNameResolution = {
	name: string;
	roleId: string | null;
	reason: 'not-found' | 'ambiguous' | null;
};

export const toResolveTenantRoleNameResolutions = (
	result: ResolveTenantRoleNamesAsStaffResult | null | undefined,
): ResolveTenantRoleNameResolution[] =>
	(result?.names ?? [])
		.filter(
			(item): item is NonNullable<typeof item> =>
				item !== null && item !== undefined,
		)
		.map((item) => ({
			name: normalizeString(item.name) ?? '',
			roleId: normalizeString(item.roleId?.toString()) || null,
			reason:
				item.reason === 'not-found' || item.reason === 'ambiguous'
					? item.reason
					: null,
		}));

export type ResolveTenantRoleNamesInput = {
	tenantId: string;
	names: string[];
};

export const useResolveTenantRoleNamesMutation = () =>
	staffTenantRolesApi.resolveNames.useMutation();

export const useStaffTenantRolesQuery = (
	variables: StaffTenantRolesQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantRolesApi.list.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useCreateStaffTenantRoleMutation = () =>
	staffTenantRolesApi.create.useMutation();

export const useUpdateStaffTenantRoleMutation = () =>
	staffTenantRolesApi.update.useMutation();

export const useDeleteStaffTenantRoleMutation = () =>
	staffTenantRolesApi.remove.useMutation();

export const useBulkDeleteStaffTenantRolesMutation = () =>
	staffTenantRolesApi.bulkRemove.useMutation();

export const useStaffTenantRoleDetailsQuery = (
	variables: StaffTenantRoleDetailsQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantRolesApi.details.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

/**
 * A breadcrumb `entity` crumb's `query`/`select` pair for the tenant-role
 * detail route — same query key as `useStaffTenantRoleDetailsQuery`, so
 * TanStack Query dedupes and a cached name paints the crumb instantly.
 */
export const staffTenantRoleCrumbQuery = (
	params: Record<string, string>,
): EntityCrumbQuery => ({
	queryKey: staffTenantRolesApi.details.getKey({
		tenantId: params.tenantId,
		roleId: params.roleId,
	}),
	queryFn: async () =>
		staffTenantRolesApi.details.fetcher({
			tenantId: params.tenantId,
			roleId: params.roleId,
		}),
});

export const selectStaffTenantRoleCrumbName = (
	data: unknown,
): string | undefined =>
	toStaffTenantRoleDetails(data as GetTenantRoleByIdResponse | null | undefined)
		?.name;

export const useStaffTenantRolePermissionKeysQuery = (
	variables: StaffTenantRolePermissionKeysQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantRolesApi.permissionKeys.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useStaffTenantRoleMembersQuery = (
	variables: StaffTenantRoleMembersQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantRolesApi.members.useQuery({
		variables,
		enabled: options?.enabled ?? true,
	});

export const useStaffTenantRoleMemberAssignmentResolutionQuery = (
	variables: StaffTenantRoleUserAssignmentResolutionQueryVariables,
	options?: {
		enabled?: boolean;
	},
) =>
	staffTenantRolesApi.memberAssignmentResolution.useQuery({
		variables,
		enabled: (options?.enabled ?? true) && variables.userAccountIds.length > 0,
	});

export const useStaffTenantPermissionCatalogQuery = (
	variables?: StaffTenantPermissionCatalogQueryVariables,
) =>
	staffTenantPermissionCatalogApi.catalog.useQuery({
		variables: variables ?? {},
	});

export const useAssignStaffTenantRolePermissionMutation = (
	meta?: MutationFeedbackMeta,
) =>
	staffTenantRolesApi.assignPermission.useMutation(meta ? { meta } : undefined);

export const useUnassignStaffTenantRolePermissionMutation = (
	meta?: MutationFeedbackMeta,
) =>
	staffTenantRolesApi.unassignPermission.useMutation(
		meta ? { meta } : undefined,
	);

// Assigning changes the role's members, its counts and each member's role pills.
export const useBulkAssignStaffTenantRoleMembersMutation = () => {
	const queryClient = useQueryClient();

	return staffTenantRolesApi.bulkAssignMembers.useMutation({
		onSuccess: () => {
			void invalidateAllStaffTenantScopes(queryClient);
		},
	});
};

export const useUnassignStaffTenantRoleUserMutation = () => {
	const queryClient = useQueryClient();

	return staffTenantRolesApi.unassignMember.useMutation({
		onSuccess: () => {
			void invalidateAllStaffTenantScopes(queryClient);
		},
	});
};
