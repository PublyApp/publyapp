import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	tenantAccountProfileApi,
	toAccountProfile,
	useAccountProfileQuery,
} from '~/lib/query/tenant-account-profile';
import {
	resolveWorkspaceTenantIdFromCache,
	tenantsForPickerApi,
	useResolvedWorkspaceTenantId,
} from '~/lib/query/tenants-for-picker';

import {
	LOCALE_LABELS,
	isSupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

import { LeaveGuardDialog } from '../_leave-guard-dialog';
import { WorkspacePageHeader } from '../_workspace-page-parts';
import {
	ProfileErrorCard,
	ProfileIdentityCard,
	ProfileLoadingCard,
	ProfilePreferencesCard,
} from './_profile-cards';
import {
	type AccountProfileValues,
	getAccountProfileSchema,
} from './_profile-form';
import { useProfileSave } from './_use-profile-save';

/** The page's queries: the profile plus the picker `useResolvedWorkspaceTenantId`
 * reads (the shell observes it, so the helper never fetches it). */
const accountProfileQueries = ({ tenantId }: { tenantId: string }) => ({
	profile: {
		options: tenantAccountProfileApi.profile,
		variables: { tenantId },
	},
	picker: { options: tenantsForPickerApi.list, variables: undefined },
});

/**
 * The tenant user's own profile, editable through the real tenant-scoped
 * PATCH endpoint (`/account/profile`). Identity fields (avatar, first/last
 * name) come from the tenant-scoped profile query and are writable; email is
 * not editable through this endpoint and stays read-only. Bio/language/
 * timezone still have no backend and keep the read-only affordance.
 */
const AccountProfilePage = () => {
	const { t, i18n } = useTranslation(['account', 'common']);
	const tenantId = useResolvedWorkspaceTenantId();
	const query = useAccountProfileQuery(tenantId);
	const { refetch } = query;
	const profile = toAccountProfile(query.data);

	const localeLabel = isSupportedLanguage(i18n.resolvedLanguage)
		? LOCALE_LABELS[i18n.resolvedLanguage]
		: undefined;
	const avatarSeed =
		profile?.displayName || profile?.email || t('common:un-named');

	// Language-keyed resolver: schema + resolver built once per language, not
	// once per render.
	const resolver = useLanguageKeyedZodResolver<AccountProfileValues>(
		getAccountProfileSchema,
		['account', 'common'],
	);

	const methods = useForm<AccountProfileValues>({
		resolver,
		defaultValues: {
			firstName: profile?.firstName ?? '',
			lastName: profile?.lastName ?? '',
			avatarUrl: profile?.avatarUrl ?? '',
			email: profile?.email ?? '',
		},
	});

	const { reset } = methods;
	const { isDirty } = methods.formState;
	const blocker = useLeaveGuard(() => isDirty);

	// `useForm` captures defaultValues at first render, when the query is still
	// unresolved (skeletons are showing), so the fields would otherwise stay
	// empty forever. Hydrate the form from the loaded query exactly once per
	// resolved tenant, mirroring the staff user-edit form idiom
	// ($userId-edit.tsx) — never on background refetches, and never over an
	// in-flight edit on the same tenant.
	const hydratedTenantIdRef = useRef<string | null>(null);

	useEffect(() => {
		if (
			!query.isSuccess ||
			!profile ||
			hydratedTenantIdRef.current === tenantId
		) {
			return;
		}

		reset({
			firstName: profile.firstName ?? '',
			lastName: profile.lastName ?? '',
			avatarUrl: profile.avatarUrl ?? '',
			email: profile.email,
		});
		hydratedTenantIdRef.current = tenantId;
	}, [query.isSuccess, profile, tenantId, reset]);

	const { onSubmit, serverError, shouldLogout, isSubmittingForm } =
		useProfileSave(methods, tenantId);

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<div className="space-y-5" data-testid="tenant-account-profile-page">
			<WorkspacePageHeader titleKey="profile" />

			<QueryDisplay
				query={query}
				LoadingSlot={<ProfileLoadingCard />}
				ErrorSlot={<ProfileErrorCard onRetry={() => void refetch()} />}
			>
				{() => (
					<>
						<ProfileIdentityCard
							profile={profile}
							avatarSeed={avatarSeed}
							serverError={serverError}
							methods={methods}
							onSubmit={onSubmit}
							isSubmittingForm={isSubmittingForm}
						/>
						<ProfilePreferencesCard localeLabel={localeLabel} />
					</>
				)}
			</QueryDisplay>
			<LeaveGuardDialog blocker={blocker} />
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant/account/')({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'account-settings', to: '/tenant/account' },
			{ kind: 'label', labelKey: 'profile' },
		],
		i18nNamespaces: ['account'],
	},
	loader: ({ context }) => {
		const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
		if (tenantId === null) {
			return;
		}
		preloadRouteQueries(
			context.queryClient,
			accountProfileQueries({ tenantId }),
		);
	},
	component: AccountProfilePage,
});
