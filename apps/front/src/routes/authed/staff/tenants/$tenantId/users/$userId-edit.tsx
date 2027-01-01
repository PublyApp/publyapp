import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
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

	useEffect(() => {
		if (userFormValues === null) {
			return;
		}

		// keepDirtyValues preserves any field the user has already edited while
		// still applying server changes to fields that are still pristine — a
		// plain reset() would silently overwrite in-progress edits on every
		// background refetch (r5-tenants-F2).
		reset(userFormValues, { keepDirtyValues: true });
	}, [reset, userFormValues]);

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
								return <TenantUserEditLoading />;
							}

							const isSubmittingForm = isSaving;
							const saveDisabled =
								isSubmittingForm ||
								!formState.isDirty ||
								!tenantId.length ||
								!userId.length;

							return (
								<TenantDetailsPageShell
									tenant={tenant}
									activeSection="users"
									summary={t('edit-tenant-user-summary')}
									testId="staff-tenant-user-edit-page"
								>
									<TenantUserEditHeader tenantId={tenantId} userId={userId} />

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
