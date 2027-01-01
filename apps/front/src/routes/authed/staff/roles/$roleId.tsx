import { IconArrowLeft } from '@tabler/icons-react';
import { createFileRoute, Link, useBlocker } from '@tanstack/react-router';
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { Card } from '~/components/ui/card';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	DetailAside,
	DetailGrid,
	DetailMain,
} from '~/components/ui/detail-layout';
import { useStaffRights } from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffRoleUsersApi,
	useStaffRoleUsersQuery,
	toStaffRoleUserRows,
} from '~/lib/query/staff-role-users';
import {
	selectStaffRoleCrumbName,
	staffPermissionCatalogApi,
	staffRoleCrumbQuery,
	staffRolesApi,
	type StaffPermissionCatalog,
	toStaffRoleDetails,
	useStaffPermissionCatalogQuery,
	useStaffRoleDetailsQuery,
	useStaffRolePermissionKeysQuery,
} from '~/lib/query/staff-roles';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { StaffRoleAboutCard } from './$roleId/_about-card';
import { AssignMembersDrawer } from './$roleId/_assign-members-drawer';
import { RoleDetailsError, RoleDetailsLoading } from './$roleId/_detail-views';
import { StaffRoleIdentityHeader } from './$roleId/_identity-header';
import { renderStaffRoleMembersCard } from './$roleId/_members-card-content';
import { StaffRoleNotFound } from './$roleId/_not-found';
import { StaffRolePermissionsCardBody } from './$roleId/_permissions-card-body';
import { StaffRoleEditDetailsDrawer } from './$roleId/_role-edit-details-drawer';
import { useAssignMembers } from './$roleId/_use-assign-members';

/** Search state for the staff-role detail page (#819): the edit drawer's
 * open flag, mirroring the tenant role detail layout's `?edit=1`. */
type StaffRoleDetailsSearchParams = {
	edit?: 1;
	assign?: 1;
};

/** The flags are the NUMBER 1; two drawers never open together (edit wins). */
const isFlagOn = (value: unknown): boolean =>
	value === 1 || (typeof value === 'string' && value.trim() === '1');

const parseStaffRoleDetailsSearchParams = (
	search: Record<string, unknown>,
): StaffRoleDetailsSearchParams => {
	const edit = isFlagOn(search.edit);
	return {
		edit: edit ? 1 : undefined,
		assign: !edit && isFlagOn(search.assign) ? 1 : undefined,
	};
};

/** The page's four queries, declared once: the loader warms them and the page
 * reads the same variables. */
const staffRoleQueries = ({
	roleId,
	locale,
}: {
	roleId: string;
	locale: string;
}) => ({
	roleDetails: {
		options: staffRolesApi.details,
		variables: { roleId },
	},
	permissionKeys: {
		options: staffRolesApi.permissionKeys,
		variables: { roleId },
	},
	permissionCatalog: {
		options: staffPermissionCatalogApi.catalog,
		variables: { language: locale },
	},
	users: {
		options: staffRoleUsersApi.users,
		variables: { roleId, size: 5 },
	},
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
});

/** Writes the edit drawer's `?edit=1` flag, in place: `replace` keeps Back from
 * bouncing through it, and the page does not move.
 *
 * A deep link to the system role's edit drawer is an impossible state:
 * canonicalize the flag away at the router boundary, the way the tenant role
 * page does. The page derives the drawer's open state from the role, so nothing
 * opens while the flag is being cleared. */
const useEditFlag = (isEditLocked: boolean) => {
	const { edit } = Route.useSearch();
	const navigate = Route.useNavigate();
	const setEditFlag = useCallback(
		(isOpen: boolean): void => {
			void navigate({
				search: (
					previous: StaffRoleDetailsSearchParams,
				): StaffRoleDetailsSearchParams => ({
					...previous,
					edit: isOpen ? 1 : undefined,
					assign: undefined,
				}),
				replace: true,
				resetScroll: false,
			});
		},
		[navigate],
	);

	useEffect(() => {
		if (isEditLocked && edit === 1) {
			setEditFlag(false);
		}
	}, [edit, isEditLocked, setEditFlag]);

	return setEditFlag;
};

/** « N of M granted », or « Full access »: the full-access role has no count. */
const describePermissionsCount = ({
	t,
	isFullAccess,
	granted,
	catalog,
}: {
	t: (key: string, options?: Record<string, unknown>) => string;
	isFullAccess: boolean;
	granted: number;
	catalog: StaffPermissionCatalog | undefined;
}): string | number => {
	if (isFullAccess) {
		return t('full-access');
	}
	let total = 0;
	for (const module of Object.values(catalog ?? {})) {
		total += Object.keys(module).length;
	}
	if (total === 0) {
		return granted;
	}
	return t('permissions-of-total-granted', { count: granted, total });
};

const useAssignFlag = () => {
	const navigate = Route.useNavigate();

	return (isOpen: boolean): void =>
		void navigate({
			search: (
				previous: StaffRoleDetailsSearchParams,
			): StaffRoleDetailsSearchParams => ({
				...previous,
				assign: isOpen ? 1 : undefined,
				edit: undefined,
			}),
			replace: !isOpen,
			resetScroll: false,
		});
};

/** What the viewer may do with the edit drawer. It opens only when the right is held (never while the rights load or if they failed); `?edit=1` is cleared only when the drawer cannot open for a known reason: the full-access role, or rights known and refusing. */
const useEditRights = (isSystemRole: boolean) => {
	const rights = useStaffRights();
	const mayEdit = !isSystemRole && rights.can('staff.roles.update_for_staff');
	return {
		mayOpenEdit: mayEdit,
		isEditLocked: isSystemRole || (rights.isReady && !mayEdit),
	};
};

/** The members card of the role page: five members and a link to all of them. */
const StaffRoleMembersCard = ({
	roleId,
	userCount,
	content,
}: {
	roleId: string;
	userCount: number | null;
	content: ReactNode;
}) => {
	const { t } = useTranslation('common');
	return (
		<Card className="publy-detail-card">
			<div className="publy-detail-card-header">
				<span className="text-[14px] font-semibold">
					{t('members')}
					{userCount === null ? null : (
						<span className="font-normal text-[var(--publy-foreground-subtle)]">
							{' '}
							· {userCount}
						</span>
					)}
				</span>
				<Link
					to="/staff/roles/$roleId/users"
					params={{ roleId }}
					className="text-[12px] no-underline text-[var(--publy-foreground-muted)]"
				>
					{t('view-all')}
				</Link>
			</div>
			<div className="flex flex-col">{content}</div>
		</Card>
	);
};

const isLogoutFailure = (failure: unknown): boolean =>
	failure !== null && shouldLogoutForFailure(failure);

const StaffRoleDetailsPage = () => {
	const { roleId } = Route.useParams();
	const search = Route.useSearch();
	const { t, i18n } = useTranslation('common');

	const queries = staffRoleQueries({ roleId, locale: i18n.language });
	const detailQuery = useStaffRoleDetailsQuery(queries.roleDetails.variables);
	const permissionKeysQuery = useStaffRolePermissionKeysQuery(
		queries.permissionKeys.variables,
	);
	const permissionCatalogQuery = useStaffPermissionCatalogQuery(
		queries.permissionCatalog.variables,
	);
	const usersQuery = useStaffRoleUsersQuery(queries.users.variables);
	// Mapped before the early returns so the system-role guard below can read
	// the loaded role without mapping it twice.
	const details = toStaffRoleDetails(detailQuery.data);

	// #819 — the edit drawer's open flag lives in the URL (`?edit=1`), the way
	// the tenant role detail page hosts its own drawer.
	const [isEditFormDirty, setIsEditFormDirty] = useState(false);
	const [shouldRedirectToLogout, setShouldRedirectToLogout] = useState(false);
	// An app-initiated close/save navigation is the page closing its OWN
	// drawer; the guard below must never block that transition even while the
	// drawer's dirty flag is being flushed asynchronously (W8-DRAWER).
	const editDrawerNavBypassRef = useRef(false);
	// The seeded full-access system role has no editable state, so `?edit=1`
	// is not a view state this page can honour: the flag must not open the
	// drawer even for one frame while it is being canonicalized away below.
	const isSystemRole = details?.isFullAccess === true;
	const { mayOpenEdit, isEditLocked } = useEditRights(isSystemRole);
	const isEditDrawerOpen = search.edit === 1 && mayOpenEdit;
	const setEditFlag = useEditFlag(isEditLocked);
	const writeAssignFlag = useAssignFlag();
	const assign = useAssignMembers({
		isFlagOn: search.assign === 1,
		mayGive: details?.mayGive === true,
		onOpenChange: writeAssignFlag,
	});
	const setEditDrawerOpen = (isOpen: boolean): void => {
		// Opening re-arms the guard for the new draft; every close here is
		// either a clean close or an already-confirmed discard/save.
		editDrawerNavBypassRef.current = !isOpen;
		setEditFlag(isOpen);
	};

	// Only an OPEN drawer holding a DIRTY draft is work the user can lose; the
	// bypass ref keeps the app's own close/save transition unblocked.
	const hasUnsavedWork = isEditDrawerOpen && isEditFormDirty;
	const editDrawerBlocker = useBlocker({
		enableBeforeUnload: hasUnsavedWork,
		shouldBlockFn: () =>
			isEditDrawerOpen && isEditFormDirty && !editDrawerNavBypassRef.current,
		withResolver: true,
	});

	if (shouldRedirectToLogout) {
		return <LogoutRedirect />;
	}

	// Hoisted so the fatal-error gates read plain locals, not query flags.
	const detailError = detailQuery.error;
	const permissionKeysError = permissionKeysQuery.error;
	const permissionCatalogError = permissionCatalogQuery.error;
	const usersError = usersQuery.error;
	const failures = [
		detailError,
		permissionKeysError,
		permissionCatalogError,
		usersError,
	];
	if (failures.some((failure) => isLogoutFailure(failure))) {
		return <LogoutRedirect />;
	}

	const assignedKeys = permissionKeysQuery.data?.permissionKeys ?? [];
	const catalog = (permissionCatalogQuery.data?.additionalData ?? undefined) as
		| StaffPermissionCatalog
		| undefined;
	// The catalog is optional: an absent payload is a loaded page with no
	// catalogue to show, not a missing one. The sentinel keeps `QueryDisplay`
	// out of its empty branch, which the hand-written ladder never entered.
	// #2341 M1: the catalog only feeds the optional "N of M" count, so while
	// it is pending it must gate nothing — keep the derived view out of the
	// pending branch so the whole page renders as soon as detail + keys are
	// loaded. Only an error still swaps in RoleDetailsError.
	const catalogStateQuery: QueryDisplayQuery = {
		...permissionCatalogQuery,
		isPending: false,
		data: permissionCatalogQuery.data ?? {},
	};
	const userRows = toStaffRoleUserRows(usersQuery.data?.users);
	const userCount = details?.userAccountCount ?? null;
	const membersCardContent = renderStaffRoleMembersCard({
		t,
		query: usersQuery,
		userRows,
	});

	const permissionsCountLabel = describePermissionsCount({
		t,
		isFullAccess: details?.isFullAccess === true,
		granted: assignedKeys.length,
		catalog,
	});

	return (
		<QueryDisplay
			query={detailQuery}
			LoadingSlot={<RoleDetailsLoading />}
			ErrorSlot={
				<RoleDetailsError
					error={detailError}
					onRetry={() => void detailQuery.refetch()}
				/>
			}
			EmptySlot={<StaffRoleNotFound />}
		>
			{() => (
				<QueryDisplay
					query={permissionKeysQuery}
					LoadingSlot={<RoleDetailsLoading />}
					ErrorSlot={
						<RoleDetailsError
							error={permissionKeysError}
							onRetry={() => void permissionKeysQuery.refetch()}
						/>
					}
				>
					{() => (
						<QueryDisplay
							query={catalogStateQuery}
							ErrorSlot={
								<RoleDetailsError
									error={permissionCatalogError}
									onRetry={() => void permissionCatalogQuery.refetch()}
								/>
							}
						>
							{() => {
								// A payload without its required role identity is not a
								// renderable detail page: same 404 view as an empty body.
								if (!details) {
									return <StaffRoleNotFound />;
								}

								return (
									<div
										className="publy-detail-page flex min-h-full flex-col gap-6"
										data-testid="staff-role-details-page"
									>
										<div className="mb-4">
											<Link to="/staff/roles" className="publy-back-link">
												<IconArrowLeft aria-hidden="true" className="size-3" />
												{t('back-to-roles')}
											</Link>
										</div>

										<StaffRoleIdentityHeader
											details={details}
											roleId={roleId}
											assignedCount={assignedKeys.length}
											onEdit={() => setEditDrawerOpen(true)}
											assign={assign}
										/>

										<DetailGrid>
											<DetailMain>
												{/* Permissions in this role */}
												<Card className="publy-detail-card">
													<div className="publy-detail-card-header">
														<span className="text-[14px] font-semibold">
															{t('permissions-in-this-role')}
														</span>
													</div>
													<StaffRolePermissionsCardBody
														isFullAccess={details.isFullAccess}
														assignedKeys={assignedKeys}
														catalog={catalog}
													/>
												</Card>
											</DetailMain>

											<DetailAside className="flex flex-col gap-5">
												{/* About Card */}
												<StaffRoleAboutCard
													details={details}
													permissionsCountLabel={permissionsCountLabel}
												/>

												<StaffRoleMembersCard
													roleId={roleId}
													userCount={userCount}
													content={membersCardContent}
												/>
											</DetailAside>
										</DetailGrid>

										<StaffRoleEditDetailsDrawer
											isOpen={isEditDrawerOpen}
											role={details}
											onOpenChange={setEditDrawerOpen}
											onSessionExpired={() => setShouldRedirectToLogout(true)}
											onDirtyChange={setIsEditFormDirty}
											onSaved={() => setEditDrawerOpen(false)}
										/>
										<AssignMembersDrawer
											roleId={roleId}
											roleName={details.name}
											assign={assign}
											onSessionExpired={() => setShouldRedirectToLogout(true)}
										/>
										<ConfirmDialog
											isOpen={editDrawerBlocker.status === 'blocked'}
											title={t('unsaved-changes-dialog-title')}
											description={t('unsaved-changes-dialog-description')}
											confirmLabel={t('leave-page')}
											cancelLabel={t('cancel')}
											tone="danger"
											onConfirm={() => editDrawerBlocker.proceed?.()}
											onOpenChange={(isOpen) => {
												if (!isOpen) {
													editDrawerBlocker.reset?.();
												}
											}}
										/>
									</div>
								);
							}}
						</QueryDisplay>
					)}
				</QueryDisplay>
			)}
		</QueryDisplay>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/roles/$roleId')({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'nav-staff-roles', to: '/staff/roles' },
			{
				kind: 'entity',
				query: staffRoleCrumbQuery,
				select: selectStaffRoleCrumbName,
			},
		],
		// #819: the edit drawer reads its scope-neutral picker labels from the
		// shared `staff-tenant-roles` catalogue.
		i18nNamespaces: ['staff-tenant-roles'],
	},
	validateSearch: (search) =>
		parseStaffRoleDetailsSearchParams(search as Record<string, unknown>),
	loader: ({ context, params }) => {
		preloadRouteQueries(
			context.queryClient,
			staffRoleQueries({ roleId: params.roleId, locale: context.locale }),
		);
	},
	component: StaffRoleDetailsPage,
});
