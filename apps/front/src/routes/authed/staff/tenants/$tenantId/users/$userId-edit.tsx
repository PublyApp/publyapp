import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { runSave } from '~/lib/forms/run-save';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	selectStaffTenantUserCrumbName,
	staffTenantUserCrumbQuery,
	toStaffTenantUserDetails,
	useStaffTenantUserDetailsQuery,
	useUpdateStaffTenantUserMutation,
} from '~/lib/query/staff-tenant-users';
import {
	invalidateAllStaffTenantScopes,
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	TenantDetailsError,
	TenantDetailsLoading,
	TenantDetailsPageShell,
} from '../_tenant-details-shell';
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
import {
	buildTenantUserEditPayload,
	buildTenantUserEditSchema,
	type TenantUserEditValues,
} from './_edit-schema';
import { applyTenantUserUpdateFailure } from './_edit-submit-handler';
import { tenantUserQueries } from './_preload-spec';

const StaffTenantUserEditPage = () => {
	const { tenantId, userId } = Route.useParams();
	const navigate = Route.useNavigate();
	const { t } = useTranslation('common');
	const queryClient = useQueryClient();
	const [shouldLogout, setShouldLogout] = useState(false);
	const [rootValidationError, setRootValidationError] = useState('');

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
	const updateTenantUser = useUpdateStaffTenantUserMutation();
	const user = toStaffTenantUserDetails(detailsQuery.data);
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
	const { handleSubmit, reset, formState } = methods;
	const { isSubmitting, isDirty } = formState;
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

							const onSubmit = handleSubmit(async (values) => {
								const payload = buildTenantUserEditPayload({
									tenantId,
									userId,
									values,
									dirtyFields: formState.dirtyFields,
								});

								const saved = await runSave(
									() => {
										setRootValidationError('');
										return updateTenantUser.mutateAsync(payload);
									},
									(error) => {
										if (shouldLogoutForFailure(error)) {
											setShouldLogout(true);
											return;
										}

										applyTenantUserUpdateFailure({
											failure: toApiFailure(error),
											fallback: t('tenant-user-update-failed'),
											setError: methods.setError,
											setRootValidationError,
										});
									},
								);
								if (!saved) {
									return;
								}

								await invalidateAllStaffTenantScopes(queryClient);
								// The saved form still reads as unsaved: nothing is lost by leaving.
								void navigate({
									to: '/staff/tenants/$tenantId/users/$userId',
									params: { tenantId, userId },
									ignoreBlocker: true,
								});
							});

							const isSubmittingForm =
								isSubmitting || updateTenantUser.isPending;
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
