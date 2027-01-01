import { IconAlertCircle } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { EditLockedNote } from '~/components/edit-page-header';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { Form, FormPageLayout } from '~/components/field';
import QueryDisplay from '~/components/query-display';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useSyncFormValues } from '~/lib/forms/use-sync-form-values';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import { StaffRightsPending } from '~/lib/permissions/staff-rights-pending';
import { useStaffRights } from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	staffTenantsApi,
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	useTenantLocaleOptions,
	useTenantTimezoneOptions,
	type TranslateFn,
} from '../_tenant-form-shared';
import { UnsavedChangesDialog } from '../_unsaved-changes-dialog';
import {
	getRelativeTimeParts,
	TenantDetailsError,
	TenantDetailsLoading,
} from './$tenantId/_tenant-details-shell';
import { TenantEditPreviewAside } from './_tenantId-edit-preview';
import { useSaveTenant } from './_tenantId-edit-save';
import {
	TenantEditActionBar,
	TenantEditContactSection,
	TenantEditHeader,
	TenantEditIdentitySection,
	TenantEditNotesSection,
	TenantEditServerError,
	TenantEditOrganizationSection,
	TenantEditRegionalSection,
} from './_tenantId-edit-sections';
import { resolvePreviewMaxUsers } from './_tenantId-edit-submit';
import {
	buildEditTenantSchema,
	EMPTY_FORM_VALUES,
	toEditTenantFormValues,
	type EditTenantFormValues,
} from './_tenantId-edit-types';
import { getWebsiteHostname } from './tenant-organization-profile-fields';

/** The page's one query, declared once: the loader warms it and the page reads
 * the same variables. */
const tenantEditQueries = ({ tenantId }: { tenantId: string }) => ({
	// The form is read only for a viewer who may not update: warmed so it never flashes.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
	details: {
		options: staffTenantsApi.detail,
		variables: { tenantId },
	},
});

const formatLastActive = (t: TranslateFn, value: Date | null) => {
	const parts = getRelativeTimeParts(value);
	// data-honesty-ignore: relative-time "never active" fallback, not a fabricated identity
	return parts ? t(parts.key, { count: parts.count }) : '—';
};

const StaffTenantEditRoute = () => {
	const { tenantId } = Route.useParams() as { tenantId: string };
	const { t, i18n } = useTranslation('common');
	const navigate = Route.useNavigate();
	const detailsQuery = useStaffTenantDetailsQuery(
		tenantEditQueries({ tenantId }).details.variables,
		{ enabled: tenantId.length > 0 },
	);
	// Memoized on data identity: toStaffTenantDetails returns a fresh object
	// every render, which would invalidate the form-values memo below each
	// render and re-trigger the reset() effect in a loop.
	const tenant = useMemo(
		() => toStaffTenantDetails(detailsQuery.data),
		[detailsQuery.data],
	);
	const tenantFormValues = useMemo(
		() => toEditTenantFormValues(tenant),
		[tenant],
	);

	// Language-keyed resolver: rebuilds when translations change so error
	// messages stay localized; see use-language-keyed-zod-resolver.
	const resolver = useLanguageKeyedZodResolver<EditTenantFormValues>(
		buildEditTenantSchema,
		'common',
	);

	const methods = useForm<EditTenantFormValues>({
		resolver,
		defaultValues: EMPTY_FORM_VALUES,
	});
	const {
		formState: { isDirty },
		control,
		reset,
	} = methods;
	const { onSubmit, shouldLogout, isPending, isLocked } = useSaveTenant({
		tenantId,
		methods,
		onSaved: () => {
			// The saved form still reads as unsaved: nothing is lost by leaving.
			void navigate({
				to: '/staff/tenants/$tenantId',
				params: { tenantId },
				ignoreBlocker: true,
			});
		},
	});
	const watchedName = useWatch({ control, name: 'name' }) ?? '';
	const watchedMaxUsers = useWatch({ control, name: 'maxUsers' });
	const watchedLogoUrl = useWatch({ control, name: 'logoUrl' }) ?? '';
	const watchedWebsiteUrl = useWatch({ control, name: 'websiteUrl' }) ?? '';

	const rights = useStaffRights();
	const isFieldsDisabled = isPending || isLocked;
	const blocker = useLeaveGuard(() => isDirty);

	const localeOptions = useTenantLocaleOptions(t);
	const timezoneOptions = useTenantTimezoneOptions(t);

	useSyncFormValues(reset, tenantFormValues);

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	// Hoisted so the fatal-error gate reads a plain local, not a query flag —
	// QueryDisplay owns the loading/error/data rendering below.
	const detailsError = detailsQuery.error;
	if (detailsError !== null && shouldLogoutForFailure(detailsError)) {
		return <LogoutRedirect />;
	}

	const renderTenantMissingSlot = (
		<AppErrorView
			icon={IconAlertCircle}
			code={t('error-500-code')}
			title={t('tenant-details-error-title')}
			description={t('tenant-response-incomplete')}
			testId="staff-tenant-edit-not-found"
		/>
	);

	return (
		<QueryDisplay
			query={detailsQuery}
			LoadingSlot={<TenantDetailsLoading />}
			ErrorSlot={
				<TenantDetailsError
					error={detailsError}
					onRetry={() => void detailsQuery.refetch()}
				/>
			}
		>
			{() => {
				if (!tenant) {
					return renderTenantMissingSlot;
				}
				// The rights decide what the form offers: it appears once they are known.
				if (!rights.isReady) {
					return <StaffRightsPending rights={rights} />;
				}

				const previewName = watchedName.trim() ? watchedName : tenant.name;
				const previewMaxUsers = resolvePreviewMaxUsers(
					watchedMaxUsers,
					tenant.maxUsers,
				);
				// data-honesty-ignore: tenant code is a documented OPTIONAL field — a tenant without an assigned workspace slug has none, this is not fabricated identity data
				const slugFieldCode = tenant.code ?? '—';
				// data-honesty-ignore: tenant code is a documented OPTIONAL field — a tenant without an assigned workspace slug has none, this is not fabricated identity data
				const previewCode = tenant.code ?? '—';

				return (
					<FormPageLayout width={960} data-testid="staff-tenant-edit-page">
						<TenantEditHeader t={t} tenantId={tenantId} />
						<EditLockedNote isLocked={isLocked} />

						<Form methods={methods} onSubmit={onSubmit}>
							<TenantEditServerError
								message={methods.formState.errors.root?.server?.message}
							/>
							<div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_320px] lg:gap-9">
								<div className="order-2 flex min-w-0 flex-col gap-8 lg:order-1">
									<TenantEditOrganizationSection
										t={t}
										isPending={isFieldsDisabled}
										code={slugFieldCode}
										previewName={previewName}
										usersCount={tenant.usersCount}
										previewMaxUsers={previewMaxUsers}
									/>
									<TenantEditIdentitySection
										t={t}
										isPending={isFieldsDisabled}
									/>
									<TenantEditContactSection
										t={t}
										isPending={isFieldsDisabled}
									/>
									<TenantEditRegionalSection
										t={t}
										isPending={isFieldsDisabled}
										localeOptions={localeOptions}
										timezoneOptions={timezoneOptions}
									/>
									<TenantEditNotesSection t={t} isPending={isFieldsDisabled} />
								</div>

								<TenantEditPreviewAside
									t={t}
									language={i18n.language}
									tenant={tenant}
									previewName={previewName}
									previewLogoUrl={watchedLogoUrl.trim() || null}
									previewCode={previewCode}
									previewMaxUsers={previewMaxUsers}
									websiteHostname={getWebsiteHostname(watchedWebsiteUrl)}
									lastActiveLabel={formatLastActive(t, tenant.lastActivityAt)}
								/>
							</div>

							<TenantEditActionBar
								t={t}
								isPending={isPending}
								isLocked={isLocked}
								isDirty={isDirty}
								onReset={() => {
									if (tenantFormValues) {
										reset(tenantFormValues);
									}
								}}
								onCancel={() => {
									void navigate({
										to: '/staff/tenants/$tenantId',
										params: { tenantId },
									});
								}}
							/>
						</Form>

						<UnsavedChangesDialog t={t} blocker={blocker} />
					</FormPageLayout>
				);
			}}
		</QueryDisplay>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/edit',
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
			{ kind: 'label', labelKey: 'common:edit' },
		],
	},
	loader: ({ context, params }) => {
		preloadRouteQueries(
			context.queryClient,
			tenantEditQueries({ tenantId: params.tenantId }),
		);
	},
	component: StaffTenantEditRoute,
});
