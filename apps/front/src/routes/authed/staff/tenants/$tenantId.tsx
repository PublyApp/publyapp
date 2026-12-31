import { IconAlertCircle } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	DetailAside,
	DetailGrid,
	DetailMain,
} from '~/components/ui/detail-layout';
import { lifecycleConfirmTone } from '~/lib/lifecycle-action-variant';
import {
	STAFF_TENANT_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffTenantUsersApi,
	useStaffTenantUsersQuery,
} from '~/lib/query/staff-tenant-users';
import {
	invalidateStaffTenants,
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	staffTenantsApi,
	toStaffTenantDetails,
	useDeleteStaffTenantMutation,
	useReactivateStaffTenantMutation,
	useStaffTenantDetailsQuery,
	useSuspendStaffTenantMutation,
} from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	tenantOwnersPreviewVariables,
	tenantUsersPreviewVariables,
} from './$tenantId/_preload-spec';
import { TenantDangerZone } from './$tenantId/_tenant-danger-zone';
import {
	TenantDetailsError,
	TenantDetailsLoading,
	TenantDetailsPageShell,
} from './$tenantId/_tenant-details-shell';
import { TenantDetailsStatRow } from './$tenantId/_tenant-details-stat-row';
import {
	resolveLifecycleDescription,
	resolveLifecycleTitle,
} from './$tenantId/_tenant-lifecycle-copy';
import { OrganizationCard } from './$tenantId/_tenant-org-card';
import { OwnersCard } from './$tenantId/_tenant-owners-card';
import { UsersPreviewCard } from './$tenantId/_tenant-users-preview-card';

const TENANT_STATUS_ACTIVE = 'Active';
const TENANT_STATUS_SUSPENDED = 'Suspended';

type PendingLifecycleAction = 'suspend' | 'reactivate' | 'delete' | null;

/** The page's queries, declared once: the loader warms them and the page reads
 * the same variables. `owners` feeds the stat row and owners card, `users` the
 * five-row preview card. */
const tenantDetailsQueries = ({ tenantId }: { tenantId: string }) => ({
	// The shell offers « Edit » only to a viewer who may: warmed so it never flashes.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
	details: {
		options: staffTenantsApi.detail,
		variables: { tenantId },
	},
	owners: {
		options: staffTenantUsersApi.list,
		variables: tenantOwnersPreviewVariables(tenantId),
	},
	users: {
		options: staffTenantUsersApi.list,
		variables: tenantUsersPreviewVariables(tenantId),
	},
});

type TenantDetails = NonNullable<ReturnType<typeof toStaffTenantDetails>>;

/** The suspend / reactivate / delete confirmations of the tenant page. */
const useTenantLifecycle = ({
	tenant,
	pendingAction,
	setPendingAction,
	onSessionExpired,
}: {
	tenant: TenantDetails;
	pendingAction: PendingLifecycleAction;
	setPendingAction: (action: PendingLifecycleAction) => void;
	onSessionExpired: () => void;
}) => {
	const navigate = Route.useNavigate();
	const queryClient = useQueryClient();
	const suspendMutation = useSuspendStaffTenantMutation();
	const reactivateMutation = useReactivateStaffTenantMutation();
	const deleteMutation = useDeleteStaffTenantMutation();

	const settleFailure = (error: unknown) => {
		setPendingAction(null);
		if (shouldLogoutForFailure(error)) {
			onSessionExpired();
			return;
		}
		// A refusal says the page's actions are out of date: read again, never waiting.
		void invalidateStaffTenants(queryClient);
	};

	const handleLifecycleConfirm = async () => {
		if (pendingAction !== 'suspend' && pendingAction !== 'reactivate') {
			return;
		}
		const mutation =
			pendingAction === 'suspend' ? suspendMutation : reactivateMutation;

		try {
			await mutation.mutateAsync({ tenantId: tenant.id });
		} catch (error) {
			settleFailure(error);
			return;
		}

		setPendingAction(null);
		await invalidateStaffTenants(queryClient);
	};

	const handleDeleteConfirm = async () => {
		try {
			await deleteMutation.mutateAsync({ tenantId: tenant.id });
		} catch (error) {
			settleFailure(error);
			return;
		}

		setPendingAction(null);
		// `getKey()` with no variables is the whole family prefix, so this drops
		// every organisation's cached detail and usage; the list refreshes below.
		queryClient.removeQueries({ queryKey: staffTenantsApi.detail.getKey() });
		queryClient.removeQueries({ queryKey: staffTenantsApi.usage.getKey() });
		void invalidateStaffTenants(queryClient);
		await navigate({ to: '/staff/tenants' });
	};

	return {
		handleLifecycleConfirm,
		handleDeleteConfirm,
		isLifecyclePending:
			suspendMutation.isPending || reactivateMutation.isPending,
		isDeletePending: deleteMutation.isPending,
	};
};

const TenantDetailsLoaded = ({
	tenant,
	ownersQuery,
	onSessionExpired,
}: {
	tenant: TenantDetails;
	ownersQuery: ReturnType<typeof useStaffTenantUsersQuery>;
	onSessionExpired: () => void;
}) => {
	const { t, i18n } = useTranslation('common');
	const [pendingAction, setPendingAction] =
		useState<PendingLifecycleAction>(null);
	const lifecycle = useTenantLifecycle({
		tenant,
		pendingAction,
		setPendingAction,
		onSessionExpired,
	});

	const isActive = tenant.status === TENANT_STATUS_ACTIVE;
	const isSuspended = tenant.status === TENANT_STATUS_SUSPENDED;
	const isLifecycleUnavailable = !isActive && !isSuspended;
	const lifecycleTitle = resolveLifecycleTitle({ isActive, isSuspended, t });
	const lifecycleDescription = resolveLifecycleDescription({
		isActive,
		isSuspended,
		tenantName: tenant.name,
		t,
	});
	const lifecycleConfirmLabel = isActive ? t('suspend') : t('reactivate');
	const rights = useStaffRights();
	const mayLifecycle = rights.can(
		isActive
			? STAFF_TENANT_PERMISSION.suspend
			: STAFF_TENANT_PERMISSION.reactivate,
	);
	const mayDelete = rights.can(STAFF_TENANT_PERMISSION.delete);
	const openLifecycle = () =>
		setPendingAction(isActive ? 'suspend' : 'reactivate');
	const openDelete = () => setPendingAction('delete');

	return (
		<TenantDetailsPageShell
			tenant={tenant}
			activeSection="basics"
			testId="staff-tenant-details-page"
		>
			<TenantDetailsStatRow tenant={tenant} query={ownersQuery} t={t} />

			<DetailGrid>
				<DetailMain>
					<OrganizationCard tenant={tenant} locale={i18n.language} t={t} />
					<UsersPreviewCard tenant={tenant} t={t} />
				</DetailMain>
				<DetailAside>
					<OwnersCard tenant={tenant} query={ownersQuery} t={t} />
					<TenantDangerZone
						lifecycleTitle={lifecycleTitle}
						lifecycleDescription={lifecycleDescription}
						lifecycleConfirmLabel={lifecycleConfirmLabel}
						isLifecycleUnavailable={isLifecycleUnavailable}
						canDelete={isSuspended}
						isDeletePending={lifecycle.isDeletePending}
						onLifecycleClick={mayLifecycle ? openLifecycle : undefined}
						onDeleteClick={mayDelete ? openDelete : undefined}
						t={t}
					/>
				</DetailAside>
			</DetailGrid>

			<ConfirmDialog
				isOpen={pendingAction === 'suspend' || pendingAction === 'reactivate'}
				title={lifecycleTitle}
				description={lifecycleDescription}
				confirmLabel={lifecycleConfirmLabel}
				tone={lifecycleConfirmTone(pendingAction)}
				isPending={lifecycle.isLifecyclePending}
				onConfirm={() => void lifecycle.handleLifecycleConfirm()}
				onOpenChange={(isOpen) => isOpen || setPendingAction(null)}
			/>
			<ConfirmDialog
				isOpen={pendingAction === 'delete'}
				title={t('confirm-delete-tenant-title')}
				description={t('confirm-delete-tenant-message')}
				confirmLabel={t('delete')}
				isPending={lifecycle.isDeletePending}
				onConfirm={() => void lifecycle.handleDeleteConfirm()}
				onOpenChange={(isOpen) => isOpen || setPendingAction(null)}
			/>
		</TenantDetailsPageShell>
	);
};

const StaffTenantDetailsPage = () => {
	const { tenantId } = Route.useParams();
	const { t } = useTranslation('common');
	const [shouldLogout, setShouldLogout] = useState(false);

	const queries = tenantDetailsQueries({ tenantId });
	const query = useStaffTenantDetailsQuery(queries.details.variables, {
		enabled: tenantId.length > 0,
	});
	const ownersQuery = useStaffTenantUsersQuery(queries.owners.variables, {
		enabled: tenantId.length > 0,
	});

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	// Hoisted so the fatal-error gate reads a plain local, not a query flag —
	// QueryDisplay owns the loading/error/data rendering below.
	const queryError = query.error;
	if (queryError !== null && shouldLogoutForFailure(queryError)) {
		return <LogoutRedirect />;
	}

	const renderTenantMissingSlot = (
		<AppErrorView
			icon={IconAlertCircle}
			code={t('error-500-code')}
			title={t('tenant-details-error-title')}
			description={t('tenant-response-incomplete')}
			testId="staff-tenant-details-error"
			embedded
		/>
	);

	return (
		<QueryDisplay
			query={query}
			LoadingSlot={<TenantDetailsLoading />}
			ErrorSlot={
				<TenantDetailsError
					error={queryError}
					onRetry={() => void query.refetch()}
				/>
			}
		>
			{() => {
				const tenant = toStaffTenantDetails(query.data);
				if (!tenant) {
					return renderTenantMissingSlot;
				}
				return (
					<TenantDetailsLoaded
						tenant={tenant}
						ownersQuery={ownersQuery}
						onSessionExpired={() => setShouldLogout(true)}
					/>
				);
			}}
		</QueryDisplay>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/tenants/$tenantId')(
	{
		staticData: {
			crumbs: () => [
				{ kind: 'label', labelKey: 'nav-tenants', to: '/staff/tenants' },
				{
					kind: 'entity',
					query: staffTenantCrumbQuery,
					select: selectStaffTenantCrumbName,
				},
			],
		},
		loader: ({ context, params }) => {
			preloadRouteQueries(
				context.queryClient,
				tenantDetailsQueries({ tenantId: params.tenantId }),
			);
		},
		component: StaffTenantDetailsPage,
	},
);
