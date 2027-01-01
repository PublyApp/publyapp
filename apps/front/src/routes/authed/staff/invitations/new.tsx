import { zodResolver } from '@hookform/resolvers/zod';
import { IconArrowLeft } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { startTransition, useDeferredValue, useEffect, useState } from 'react';
import {
	useFieldArray,
	useForm,
	useWatch,
	type Resolver,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { Field, Form } from '~/components/field';
import QueryDisplay, {
	type QueryDisplayQuery,
} from '~/components/query-display';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { Input } from '~/components/ui/input';
import { LoadingSpinner } from '~/components/ui/loading-spinner';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { getAddressRefusalMessage } from '~/lib/i18n/address-refusal-message';
import {
	getLocalizedFailureMessage,
	toLocalizedFailure,
} from '~/lib/i18n/localized-failure-message';
import { getZodForI18n } from '~/lib/i18n/zod-for-i18n';
import { RequireStaffPermission } from '~/lib/permissions/require-staff-permission';
import { STAFF_INVITATION_PERMISSION } from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	invalidateStaffInvitations,
	useBulkCreateStaffInvitationsMutation,
	type StaffInvitationInput,
} from '~/lib/query/staff-invitations';
import { staffRolesApi, useStaffRolesQuery } from '~/lib/query/staff-roles';
import {
	SEARCH_MAX_LENGTH,
	trimSearchText,
} from '~/lib/url-state/table-search-params';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ValidationFailure } from '@org/shared-ts/lib/api-failure/types';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';
import { getBulkCreateInvitationsSchema } from '@org/shared-ts/validations/invitation.validations';

import {
	buildStaffRoleOptions,
	collectSelectedRoleIds,
	rememberStaffRoleNames,
	toLockedRolesHint,
} from '../_staff-role-options';

type InvitationFormValues = z.infer<
	ReturnType<typeof getBulkCreateInvitationsSchema>
>;

const DEFAULT_VALUES: InvitationFormValues = {
	invitations: [
		{
			email: '',
			roleIds: [],
		},
	],
};

const STAFF_INVITATIONS_INDEX_PATH = '/staff/invitations';

// Success-toast dwell time before redirecting to the invitations index.
const REDIRECT_DELAY_MS = 600;

const InvitationRoleField = ({
	index,
	roleLoadError,
	query,
	roleOptions,
	isPending,
}: {
	index: number;
	roleLoadError: string;
	query: ReturnType<typeof useStaffRolesQuery>;
	roleOptions: ReturnType<typeof buildStaffRoleOptions>;
	isPending: boolean;
}) => {
	const { t } = useTranslation(['staff-invitations', 'common']);
	const { t: tCommon } = useTranslation('common');
	// `QueryDisplay` reads emptiness from `data`; hand it the built options —
	// the same predicate the hand-written ladder used.
	const stateQuery: QueryDisplayQuery = { ...query, data: roleOptions };

	return (
		<QueryDisplay
			query={stateQuery}
			LoadingSlot={
				<div className="flex items-center gap-2 text-sm text-muted-foreground">
					<LoadingSpinner />
					<span>{t('common:roles')}</span>
				</div>
			}
			ErrorSlot={<p className="text-sm text-destructive">{roleLoadError}</p>}
			EmptySlot={
				<p className="text-sm text-muted-foreground">{t('no-results-found')}</p>
			}
		>
			{() => (
				<Field.CheckboxGroup
					name={`invitations.${index}.roleIds`}
					label={t('common:select-roles')}
					helperText={
						toLockedRolesHint(roleOptions, tCommon) ??
						t('select-at-least-one-role')
					}
					options={roleOptions}
					isDisabled={isPending || query.isPending}
				/>
			)}
		</QueryDisplay>
	);
};

/** The page's role picker list, declared once: the loader warms the unfiltered
 * first page and the page adds the search the user types on top of it. */
const invitationNewQueries = () => ({
	// The page is « no access » for a viewer who may not create: warmed so it never flashes.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
	roles: {
		options: staffRolesApi.list,
		variables: { limit: 20, sortId: 'name', sortOrder: 'asc' as const },
	},
});

/** One line per message of a refused request, never an empty list. */
const toServerErrors = (
	failure: ValidationFailure,
	t: (key: string, options?: { ns: string }) => string,
): string[] => {
	const addressRefusal = getAddressRefusalMessage(failure, t);
	if (addressRefusal !== undefined) {
		return [addressRefusal];
	}
	const messages = Object.values(failure.fieldErrors).flat();
	if (messages.length > 0) {
		return messages;
	}
	return [
		getLocalizedFailureMessage(failure, { fallback: t('validation-failed') }),
	];
};

/** The roles list failed to load: say why; an empty string when it did not fail. */
const describeRolesLoadError = (
	rolesError: unknown,
	t: (key: string) => string,
): string => {
	if (rolesError === null) {
		return '';
	}
	return getLocalizedFailureMessage(toApiFailure(rolesError), {
		fallback: t('common:unable-to-load-roles'),
	});
};

type StaffRolePage = Parameters<typeof rememberStaffRoleNames>[1];

/**
 * Known role names, accumulated as state. The render reads the map directly (a
 * ref read made React Compiler skip the component); fresh page rows are unioned
 * while rendering so an option label never lags one render behind its data, and
 * the state only carries history.
 */
const useKnownRoleNames = (roles: StaffRolePage): Map<string, string> => {
	const [state, setState] = useState(() => new Map<string, string>());
	const known = new Map(state);
	rememberStaffRoleNames(known, roles);
	if (known.size !== state.size) {
		setState(known);
	}
	return known;
};

const NewStaffInvitationsRoute = () => {
	const navigate = Route.useNavigate();
	const { t, i18n } = useTranslation(['staff-invitations', 'common']);
	const [roleSearch, setRoleSearch] = useState('');
	const deferredRoleSearch = useDeferredValue(roleSearch.trim());
	const [serverErrors, setServerErrors] = useState<string[]>([]);
	// Post-success redirect is driven by state: the submit handler only arms
	// a flag, and the effect below owns the timer (and its cleanup). A ref
	// write inside onSubmit taints it for React Compiler, skipping the whole
	// component.
	const [isRedirectArmed, setIsRedirectArmed] = useState(false);

	// The schema is built at validation time, so its messages always follow
	// the live language without a memo keyed on it.
	const resolver: Resolver<InvitationFormValues> = (values, context, options) =>
		zodResolver(getBulkCreateInvitationsSchema(getZodForI18n(i18n)))(
			values,
			context,
			options,
		);

	const methods = useForm<InvitationFormValues>({
		resolver,
		defaultValues: DEFAULT_VALUES,
	});

	const {
		control,
		formState: { isSubmitting, isDirty },
	} = methods;

	const blocker = useLeaveGuard(() => isDirty);
	const { fields, append, remove } = useFieldArray({
		control,
		name: 'invitations',
	});
	const watchedInvitations = useWatch({
		control,
		name: 'invitations',
	}) as StaffInvitationInput[] | undefined;

	const queries = invitationNewQueries();
	const rolesQuery = useStaffRolesQuery({
		...queries.roles.variables,
		q: trimSearchText(deferredRoleSearch),
	});
	const queryClient = useQueryClient();
	const createInvitations = useBulkCreateStaffInvitationsMutation();

	useEffect(() => {
		if (!isRedirectArmed) {
			return;
		}
		const timeout = setTimeout(() => {
			startTransition(() => {
				void navigate({
					to: STAFF_INVITATIONS_INDEX_PATH,
				});
			});
		}, REDIRECT_DELAY_MS);
		return () => {
			clearTimeout(timeout);
		};
	}, [navigate, isRedirectArmed]);

	const knownRoleNames = useKnownRoleNames(rolesQuery.data?.data);

	// Hoisted so the fatal-error gate reads a plain local, not a query flag.
	const rolesError = rolesQuery.error;
	if (shouldLogoutForFailure(rolesError)) {
		return <LogoutRedirect />;
	}

	const selectedRoleIds = collectSelectedRoleIds(
		watchedInvitations?.map((invitation) => invitation.roleIds),
	);
	const roleOptions = buildStaffRoleOptions({
		roles: rolesQuery.data?.data,
		selectedRoleIds,
		knownRoleNames,
		unavailableReason: t('common:role-unavailable-for-you'),
	});
	const isPending = isSubmitting || createInvitations.isPending;
	const roleLoadError = describeRolesLoadError(rolesError, t);

	const onSubmit = methods.handleSubmit(async (values) => {
		setServerErrors([]);

		try {
			await createInvitations.mutateAsync(values);

			await invalidateStaffInvitations(queryClient);
			methods.reset(DEFAULT_VALUES);

			// Arm the post-success redirect; the effect below owns the timer.
			setIsRedirectArmed(true);
		} catch (error) {
			const failure = toLocalizedFailure(error);
			if (failure.kind === 'validation') {
				setServerErrors(toServerErrors(failure, t));
				return;
			}
		}
	});

	return (
		<div
			className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-4"
			data-testid="staff-invitations-create-page"
		>
			<div className="space-y-1">
				<Link to={STAFF_INVITATIONS_INDEX_PATH} className="publy-back-link">
					<IconArrowLeft aria-hidden="true" className="size-3" />
					{t('common:staff-invitations')}
				</Link>
				<h1 className="publy-type-page-title">{t('common:invite-users')}</h1>
				<p className="publy-type-helper">
					{t('send-email-invitations-and-assign-staff-roles')}
				</p>
			</div>

			<Card className="space-y-4 p-4">
				<div className="space-y-1">
					<label
						className="text-sm font-medium text-foreground"
						htmlFor="role-search"
					>
						{t('common:roles')}
					</label>
					<Input
						id="role-search"
						maxLength={SEARCH_MAX_LENGTH}
						value={roleSearch}
						onChange={(event) => {
							setRoleSearch(event.target.value);
						}}
						placeholder={t('common:search')}
						autoComplete="off"
						data-testid="staff-invitations-role-search"
					/>
					<p className="text-xs text-muted-foreground">
						{t('select-at-least-one-role')}
					</p>
				</div>

				{rolesQuery.isFetching ? (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<LoadingSpinner />
						<span>{t('common:roles')}</span>
					</div>
				) : null}

				{serverErrors.length > 0 ? (
					<div className="rounded-medium border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
						<ul className="list-disc space-y-1 pl-5">
							{serverErrors.map((error) => (
								<li key={error}>{error}</li>
							))}
						</ul>
					</div>
				) : null}

				<Form methods={methods} onSubmit={onSubmit}>
					<div className="space-y-4">
						{fields.map((field, index) => (
							<Card key={field.id} className="space-y-4 p-4">
								<div className="flex items-start justify-between gap-4">
									<div className="space-y-1">
										<h2 className="text-lg font-semibold">
											{t('common:invitation')} #{index + 1}
										</h2>
										<p className="text-sm text-muted-foreground">
											{t('enter-email-and-select-roles')}
										</p>
									</div>
									{fields.length > 1 ? (
										<Button
											type="button"
											variant="destructive"
											onClick={() => {
												remove(index);
											}}
											disabled={isPending}
										>
											{t('remove-invitation')}
										</Button>
									) : null}
								</div>

								<Field.Email
									name={`invitations.${index}.email`}
									label={t('common:email-address')}
									placeholder={t('common:email-placeholder')}
									required
									disabled={isPending}
								/>

								<InvitationRoleField
									index={index}
									roleLoadError={roleLoadError}
									query={rolesQuery}
									roleOptions={roleOptions}
									isPending={isPending}
								/>
							</Card>
						))}

						<div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
							<Button
								type="button"
								variant="outline"
								onClick={() => {
									append({
										email: '',
										roleIds: [],
									});
								}}
								disabled={isPending}
								data-testid="staff-invitations-add"
							>
								{t('add-invitation')}
							</Button>
							<Button
								type="submit"
								variant="default"
								loading={isPending}
								disabled={rolesQuery.isPending}
								data-testid="staff-invitations-submit"
							>
								{t('send-invitations')}
							</Button>
						</div>
					</div>
				</Form>
			</Card>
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
		</div>
	);
};

const GuardedNewStaffInvitationsRoute = () => (
	<RequireStaffPermission permission={STAFF_INVITATION_PERMISSION.create}>
		<NewStaffInvitationsRoute />
	</RequireStaffPermission>
);

export const Route = createFileRoute('/_authed-layout/staff/invitations/new')({
	staticData: {
		i18nNamespaces: ['staff-invitations'],
		crumbs: () => [
			{
				kind: 'label',
				labelKey: 'nav-staff-invitations',
				to: '/staff/invitations',
			},
			{ kind: 'label', labelKey: 'common:new-invitation' },
		],
	},
	loader: ({ context }) => {
		preloadRouteQueries(context.queryClient, invitationNewQueries());
	},
	component: GuardedNewStaffInvitationsRoute,
});
