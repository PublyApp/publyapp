import { IconAlertCircle, IconArrowLeft } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EditLockedNote, EditPageHeader } from '~/components/edit-page-header';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import {
	Form,
	FormActionBar,
	FormPageLayout,
	ShortOnPhone,
} from '~/components/field';
import { Button } from '~/components/ui/button';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { StaffRightsPending } from '~/lib/permissions/staff-rights-pending';
import {
	STAFF_USER_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	useUpdateStaffUserMutation,
	useUpdateStaffUserRolesMutation,
} from '~/lib/query/staff-users';

import { staffUserCrumbsBase } from './$userId/_crumbs';
import { ChangeStaffUserEmailDialog } from './_change-email-dialog';
import { EditAccessSection } from './_edit-access-section';
import { EditIdentitySection } from './_edit-identity-section';
import { staffUserEditHasUnsavedChanges } from './_edit-nav-guard';
import { staffUserEditQueries } from './_edit-queries';
import { resolveStaffUserEditGate } from './_edit-query-gate';
import {
	computeActionBarStatus,
	submitStaffUserEdit,
} from './_edit-submit-handler';
import { useEditFormData } from './_use-edit-form-data';
import { StaffUserDetailsError } from './_user-details-error';

const StaffUserEditLoading = () => {
	const { t } = useTranslation(['staff-users', 'common']);

	return (
		<div
			className="mx-auto flex min-h-[50vh] w-full max-w-3xl items-center justify-center px-4 py-12"
			data-testid="staff-user-edit-loading"
		>
			<div className="flex items-center gap-3 text-sm text-muted-foreground">
				<span
					role="status"
					aria-label={t('common:loading')}
					className="size-4 animate-spin rounded-[var(--publy-radius-sm)] border-2 border-muted-foreground/30 border-t-foreground"
				/>
				<span>{t('loading-staff-user')}</span>
			</div>
		</div>
	);
};

/** What the viewer's rights allow on this form. A refused section stays on
 * screen, read only; `isReady` is false until the rights are known. */
const useStaffEditRights = (user: { canBeChanged: boolean } | null) => {
	const rights = useStaffRights();
	const target = user ?? { canBeChanged: false };
	const mayEditIdentity = rights.can(STAFF_USER_PERMISSION.update, target);
	const mayEditRoles = rights.can(STAFF_USER_PERMISSION.updateRoles, target);
	const mayChangeEmail = rights.can(STAFF_USER_PERMISSION.updateEmail, target);
	return {
		isReady: rights.isReady,
		isFailed: rights.isFailed,
		error: rights.error,
		retry: rights.retry,
		mayEditIdentity,
		mayEditRoles,
		/** At least one section can be saved. */
		mayEdit: mayEditIdentity || mayEditRoles,
		/** Something on the page can be changed, the e-mail included. */
		mayChangeAnything: mayEditIdentity || mayEditRoles || mayChangeEmail,
		mayChangeEmail,
	};
};

/** Not shown when the viewer's rights refuse both sections. */
const SaveButton = ({
	isShown,
	isSubmitting,
	isDirty,
}: {
	isShown: boolean;
	isSubmitting: boolean;
	isDirty: boolean;
}) => {
	const { t } = useTranslation(['staff-users', 'common']);

	if (!isShown) {
		return null;
	}

	return (
		<Button
			type="submit"
			disabled={isSubmitting || !isDirty}
			loading={isSubmitting}
		>
			<ShortOnPhone short={t('common:save-short')}>
				{t('common:save-changes')}
			</ShortOnPhone>
		</Button>
	);
};

const StaffUserEditPage = () => {
	const { userId } = Route.useParams();
	const navigate = Route.useNavigate();
	const queryClient = useQueryClient();
	const { t } = useTranslation(['staff-users', 'common']);
	const [shouldLogout, setShouldLogout] = useState(false);
	const [serverError, setServerError] = useState('');
	const [isChangeEmailOpen, setIsChangeEmailOpen] = useState(false);

	const {
		detailsQuery,
		assignedRolesQuery,
		rolesQuery,
		rolePagination,
		user,
		methods,
		formState,
		errors,
		isSubmitting,
		roleOptions,
		hasNoServerRoleRows,
		isRoleSearchSettled,
		deferredRoleSearch,
		roleSearch,
		setRoleSearch,
		hasLoadedRoles,
	} = useEditFormData(userId);

	const rights = useStaffEditRights(user);
	const updateStaffUser = useUpdateStaffUserMutation();
	const updateStaffUserRoles = useUpdateStaffUserRolesMutation();

	const blocker = useLeaveGuard(
		// Decides from the LIVE form values compared against the pristine
		// (hydration-time) or last-saved snapshot — never from a
		// render-frozen copy. Every closure `history.block` has stacked is
		// consulted at navigation time, so a state-based `hasSaved` flag can
		// never answer synchronously here without reading stale data exactly
		// on the post-save redirect (#1314-r1 MAJOR).
		() => staffUserEditHasUnsavedChanges(userId, methods.getValues()),
	);

	const gate = resolveStaffUserEditGate({
		details: detailsQuery,
		assignedRoles: assignedRolesQuery,
		roles: rolesQuery,
		hasLoadedRoles,
		shouldLogout,
	});
	if (gate.kind === 'logout') {
		return <LogoutRedirect />;
	}

	// The rights are part of what the form shows: no field moves once it is up.
	if (gate.kind === 'loading') {
		return <StaffUserEditLoading />;
	}

	if (!rights.isReady) {
		return <StaffRightsPending rights={rights} />;
	}

	if (gate.kind === 'error') {
		return <StaffUserDetailsError error={gate.error} onRetry={gate.retry} />;
	}

	if (!user) {
		return (
			<AppErrorView
				icon={IconAlertCircle}
				code={t('common:error-404-code')}
				title={t('staff-user-not-found-title')}
				description={t('staff-user-payload-empty')}
				testId="staff-user-edit-not-found"
			/>
		);
	}

	const onSubmit = methods.handleSubmit(async (values) => {
		const outcome = await submitStaffUserEdit({
			userId,
			values,
			dirtyFields: formState.dirtyFields,
			methods,
			updateStaffUserAsync: updateStaffUser.mutateAsync,
			updateStaffUserRolesAsync: updateStaffUserRoles.mutateAsync,
			queryClient,
			setShouldLogout,
			setServerError,
			t,
		});
		if (outcome === 'navigate') {
			await navigate({
				to: '/staff/staff-users/$userId',
				params: { userId },
			});
		}
	});

	const isSubmittingForm =
		isSubmitting || updateStaffUser.isPending || updateStaffUserRoles.isPending;
	const attentionCount = Object.keys(errors).length;
	const status = computeActionBarStatus(formState.isDirty, attentionCount, t);

	return (
		<FormPageLayout data-testid="staff-user-edit-page">
			<EditPageHeader
				back={
					<Link
						to="/staff/staff-users/$userId"
						params={{ userId }}
						className="publy-back-link"
					>
						<IconArrowLeft aria-hidden="true" className="size-3" />
						{t('common:back-to-user')}
					</Link>
				}
				title={t('edit-staff-user')}
				description={t('edit-staff-user-description')}
			/>
			<EditLockedNote isLocked={!rights.mayChangeAnything} />

			<Form methods={methods} onSubmit={onSubmit}>
				<EditIdentitySection
					isSubmittingForm={isSubmittingForm || !rights.mayEditIdentity}
					onChangeEmailClick={() => setIsChangeEmailOpen(true)}
					mayChangeEmail={rights.mayChangeEmail}
				/>

				<EditAccessSection
					isSubmittingForm={isSubmittingForm || !rights.mayEditRoles}
					roles={{
						isFetching: rolesQuery.isFetching,
						isPending: rolesQuery.isPending,
						hasNoServerRows: hasNoServerRoleRows,
						isSearchSettled: isRoleSearchSettled,
					}}
					roleOptions={roleOptions}
					deferredRoleSearch={deferredRoleSearch}
					roleSearch={roleSearch}
					onRoleSearchChange={setRoleSearch}
					pagination={{
						hasPagination:
							rolePagination.hasPreviousPage ||
							Boolean(rolesQuery.data?.nextCursor),
						pageIndex: rolePagination.pageIndex,
						hasPreviousPage: rolePagination.hasPreviousPage,
						hasNextCursor: Boolean(rolesQuery.data?.nextCursor),
						onPreviousPage: rolePagination.retreat,
						onNextPage: () =>
							rolePagination.advance(rolesQuery.data?.nextCursor ?? undefined),
					}}
				/>

				{serverError ? (
					<p className="text-sm text-destructive" role="alert">
						{serverError}
					</p>
				) : null}

				<FormActionBar status={status}>
					<Button
						type="button"
						variant="ghost"
						onClick={() => {
							void navigate({
								to: '/staff/staff-users/$userId',
								params: { userId },
							});
						}}
						disabled={isSubmittingForm}
					>
						{t('common:cancel')}
					</Button>
					<SaveButton
						isShown={rights.mayEdit}
						isSubmitting={isSubmittingForm}
						isDirty={formState.isDirty}
					/>
				</FormActionBar>
			</Form>
			<ChangeStaffUserEmailDialog
				userId={userId}
				currentEmail={user?.email ?? ''}
				isOpen={isChangeEmailOpen}
				onOpenChange={setIsChangeEmailOpen}
				onUpdated={() => setIsChangeEmailOpen(false)}
				onSessionExpired={() => setShouldLogout(true)}
			/>
			<ConfirmDialog
				isOpen={blocker.status === 'blocked'}
				title={t('common:unsaved-changes-dialog-title')}
				description={t('common:unsaved-changes-dialog-description')}
				confirmLabel={t('common:leave-page')}
				cancelLabel={t('common:cancel')}
				tone="danger"
				onConfirm={() => blocker.proceed?.()}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						blocker.reset?.();
					}
				}}
			/>
		</FormPageLayout>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/staff-users/$userId/edit',
)({
	staticData: {
		i18nNamespaces: ['staff-users'],
		crumbs: (params) => [
			...staffUserCrumbsBase(params),
			{ kind: 'label', labelKey: 'common:edit' },
		],
	},
	loader: ({ context, params }) => {
		preloadRouteQueries(
			context.queryClient,
			staffUserEditQueries({ userId: params.userId }),
		);
	},
	component: StaffUserEditPage,
});
