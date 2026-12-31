import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { EditLockedNote } from '~/components/edit-page-header';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useSyncFormValues } from '~/lib/forms/use-sync-form-values';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import { StaffRightsPending } from '~/lib/permissions/staff-rights-pending';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	selectStaffTenantUserCrumbName,
	staffTenantUserCrumbQuery,
	toStaffTenantUserDetails,
	useStaffTenantUserDetailsQuery,
} from '~/lib/query/staff-tenant-users';
import {
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	TenantDetailsError,
	TenantDetailsLoading,
	TenantDetailsPageShell,
} from '../_tenant-details-shell';
import { useMemberDetailsRights } from './_details-rights';
import {
	MissingTenantUserPayloadView,
	TenantDetailsIncompleteView,
	TenantUserEditError,
	TenantUserEditLoading,
} from './_edit-error-views';
import {
	TenantUserEditFormCard,
	TenantUserEditHeader,
} from './_edit-form-section';
import { useSaveTenantUser } from './_edit-save';
import {
	buildTenantUserEditSchema,
	type TenantUserEditValues,
} from './_edit-schema';
import { tenantUserQueries } from './_preload-spec';

const StaffTenantUserEditPage = () => {
	const { tenantId, userId } = Route.useParams();
	const navigate = Route.useNavigate();
	const { t } = useTranslation('common');

	const queries = tenantUserQueries({ tenantId, userId });
	const tenantQuery = useStaffTenantDetailsQuery(queries.details.variables, {
		enabled: tenantId.length > 0,
	});
	// Hoisted locals keep raw query flags out of the chained-query gate.
	const tenantQueryIsPending = tenantQuery.isPending;
	const tenantQueryIsError = tenantQuery.isError;
	const detailsQuery = useStaffTenantUserDetailsQuery(
		queries.userDetails.variables,
		{
			enabled:
				tenantId.length > 0 &&
				userId.length > 0 &&
				!tenantQueryIsPending &&
				!tenantQueryIsError,
		},
	);
	const user = toStaffTenantUserDetails(detailsQuery.data);
	const memberRights = useMemberDetailsRights(user);
	const resolver = useLanguageKeyedZodResolver<TenantUserEditValues>(
		buildTenantUserEditSchema,
		'common',
	);
	const methods = useForm<TenantUserEditValues>({
		resolver,
		defaultValues: {
			firstName: '',
			lastName: '',
			avatarUrl: '',
		},
	});
	const { reset, formState } = methods;
	const { isDirty } = formState;
	const { onSubmit, shouldLogout, rootValidationError, isSaving } =
		useSaveTenantUser({
			tenantId,
			userId,
			methods,
			onSaved: () => {
				// The saved form still reads as unsaved: nothing is lost by leaving.
				void navigate({
					to: '/staff/tenants/$tenantId/users/$userId',
					params: { tenantId, userId },
					ignoreBlocker: true,
				});
			},
		});
	const tenant = toStaffTenantDetails(tenantQuery.data);

	const blocker = useLeaveGuard(() => isDirty);

	const userFormValues = useMemo<TenantUserEditValues | null>(
		() =>
			user === null
				? null
				: {
						firstName: user.firstName ?? '',
						lastName: user.lastName ?? '',
						avatarUrl: user.avatarUrl ?? '',
					},
		[user],
	);

	useSyncFormValues(reset, userFormValues);

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	// Hoisted so the fatal-error gates read plain locals, not query flags —
	// QueryDisplay owns the loading/error/data rendering below.
	const tenantError = tenantQuery.error;
	if (tenantError !== null && shouldLogoutForFailure(tenantError)) {
		return <LogoutRedirect />;
	}

	const detailsError = detailsQuery.error;
	if (detailsError !== null && shouldLogoutForFailure(detailsError)) {
		return <LogoutRedirect />;
	}

	const renderUserMissingSlot = (
		<TenantDetailsIncompleteView onRetry={() => void tenantQuery.refetch()} />
	);

	return (
		<QueryDisplay
			query={tenantQuery}
			LoadingSlot={<TenantDetailsLoading />}
			ErrorSlot={
				<TenantDetailsError
					error={tenantError}
					onRetry={() => void tenantQuery.refetch()}
				/>
			}
		>
			{() => {
				if (!tenant) {
					return renderUserMissingSlot;
				}

				return (
					<QueryDisplay
						query={detailsQuery}
						LoadingSlot={<TenantUserEditLoading />}
						ErrorSlot={({ error }) => (
							<TenantUserEditError
								error={error}
								onRetry={() => void detailsQuery.refetch()}
							/>
						)}
						EmptySlot={renderUserMissingSlot}
					>
						{() => {
							if (!user) {
								return <MissingTenantUserPayloadView />;
							}
							// The rights are part of what the form shows: it never appears, then locks.
							if (!memberRights.isReady) {
								return <StaffRightsPending rights={memberRights} />;
							}

							const isSubmittingForm = isSaving;
							const saveDisabled = isSubmittingForm || !formState.isDirty;

							return (
								<TenantDetailsPageShell
									tenant={tenant}
									activeSection="users"
									testId="staff-tenant-user-edit-page"
								>
									<TenantUserEditHeader tenantId={tenantId} userId={userId} />
									<EditLockedNote isLocked={!memberRights.edit} />

									<TenantUserEditFormCard
										methods={methods}
										onSubmit={onSubmit}
										isSubmittingForm={isSubmittingForm}
										mayEdit={memberRights.edit}
										rootValidationError={rootValidationError}
										saveDisabled={saveDisabled}
									/>

									<ConfirmDialog
										isOpen={blocker.status === 'blocked'}
										title={t('unsaved-changes-dialog-title')}
										description={t('unsaved-changes-dialog-description')}
										confirmLabel={t('leave-page')}
										cancelLabel={t('cancel')}
										tone="danger"
										onConfirm={() => blocker.proceed?.()}
										onOpenChange={(isOpen) => {
											if (!isOpen) {
												blocker.reset?.();
											}
										}}
									/>
								</TenantDetailsPageShell>
							);
						}}
					</QueryDisplay>
				);
			}}
		</QueryDisplay>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/users/$userId/edit',
)({
	staticData: {
		crumbs: (params) => [
			{ kind: 'label', labelKey: 'nav-tenants', to: '/staff/tenants' },
			{
				kind: 'entity',
				to: `/staff/tenants/${params.tenantId}`,
				query: staffTenantCrumbQuery,
				select: selectStaffTenantCrumbName,
			},
			{
				kind: 'label',
				labelKey: 'common:users',
				to: `/staff/tenants/${params.tenantId}/users`,
			},
			{
				kind: 'entity',
				to: `/staff/tenants/${params.tenantId}/users/${params.userId}`,
				query: staffTenantUserCrumbQuery,
				select: selectStaffTenantUserCrumbName,
			},
			{ kind: 'label', labelKey: 'common:edit' },
		],
	},
	loader: ({ context, params }) => {
		preloadRouteQueries(
			context.queryClient,
			tenantUserQueries({
				tenantId: params.tenantId,
				userId: params.userId,
			}),
		);
	},
	component: StaffTenantUserEditPage,
});
