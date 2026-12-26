import { IconAlertCircle } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { FieldRowsSkeleton } from '~/components/ui/detail-skeleton';
import { ErrorStateSurface } from '~/components/ui/state-surface';
import { useLeaveGuard } from '~/lib/forms/use-leave-guard';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	tenantSettingsGeneralApi,
	toTenantSettingsGeneral,
	useTenantSettingsGeneralQuery,
} from '~/lib/query/tenant-settings-general';
import {
	resolveWorkspaceTenantIdFromCache,
	tenantsForPickerApi,
	useResolvedWorkspaceTenantId,
} from '~/lib/query/tenants-for-picker';

import { LOCALE_LABELS } from '@org/shared-ts/lib/i18n/shared';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { LeaveGuardDialog } from '../_leave-guard-dialog';
import { WorkspacePageHeader } from '../_workspace-page-parts';
import { SettingsGeneralDangerCard } from './_settings-general-danger-card';
import { SettingsGeneralIdentityCard } from './_settings-general-identity-card';
import { SettingsGeneralRegionalCard } from './_settings-general-regional-card';
import {
	getSettingsGeneralSchema,
	type SettingsGeneralValues,
} from './_settings-general-schema';
import {
	useSettingsGeneralHydration,
	useSettingsGeneralSubmit,
} from './_use-settings-general-submit';

// Static skeletons — module-level so they are built once, not per render
// (react-doctor/rendering-hoist-jsx).
const IDENTITY_LOADING_SLOT = (
	<div data-testid="tenant-settings-general-skeleton">
		<FieldRowsSkeleton count={5} />
	</div>
);

const REGIONAL_LOADING_SLOT = <FieldRowsSkeleton count={4} />;

/**
 * Workspace general settings, editable through the real tenant-scoped
 * endpoints (`GET/PATCH /settings/general`). Identity fields come from the
 * settings query and are writable; the danger zone still has no backend and
 * keeps the coming-later affordance.
 */
/** The page's queries: the settings plus the picker `useResolvedWorkspaceTenantId`
 * reads (the shell observes it, so the helper never fetches it). */
const tenantSettingsGeneralQueries = ({ tenantId }: { tenantId: string }) => ({
	settings: {
		options: tenantSettingsGeneralApi.settings,
		variables: { tenantId },
	},
	picker: { options: tenantsForPickerApi.list, variables: undefined },
});

const TenantSettingsGeneralPage = () => {
	const { t } = useTranslation(['settings', 'common']);
	const tenantId = useResolvedWorkspaceTenantId();
	const query = useTenantSettingsGeneralQuery(tenantId);
	const { data, isSuccess, refetch } = query;
	const settings = toTenantSettingsGeneral(data);
	const [serverError, setServerError] = useState('');
	const [shouldLogout, setShouldLogout] = useState(false);

	const localeOptions = useMemo(
		() => [
			{ value: '', label: t('common:not-set') },
			{ value: 'en', label: LOCALE_LABELS.en },
			{ value: 'fr', label: LOCALE_LABELS.fr },
		],
		[t],
	);

	const timezoneOptions = useMemo(() => {
		const zones =
			typeof Intl.supportedValuesOf === 'function'
				? Intl.supportedValuesOf('timeZone')
				: [];

		return [
			{ value: '', label: t('common:not-set') },
			...zones.map((zone) => ({ value: zone, label: zone })),
		];
	}, [t]);

	// Language-keyed resolver: the schema (and the resolver around it) are
	// built once per language, not once per render. The factory used to run
	// inline here, re-paying ~100 µs of schema construction on every render.
	const resolver = useLanguageKeyedZodResolver<SettingsGeneralValues>(
		getSettingsGeneralSchema,
		['settings', 'common'],
	);

	const methods = useForm<SettingsGeneralValues>({
		resolver,
		defaultValues: {
			name: '',
			logoUrl: '',
			legalName: '',
			description: '',
			websiteUrl: '',
			billingEmail: '',
			supportEmail: '',
			defaultLocale: '',
			timezone: '',
		},
	});

	const {
		formState: { dirtyFields, isDirty, isSubmitting },
	} = methods;
	const blocker = useLeaveGuard(() => isDirty);

	useSettingsGeneralHydration({ isSuccess, settings, tenantId, methods });
	const { onSubmit, isPending: isUpdatePending } = useSettingsGeneralSubmit({
		tenantId,
		methods,
		dirtyFields,
		setServerError,
		setShouldLogout,
	});
	const isSubmittingForm = isSubmitting || isUpdatePending;

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	// Hoisted so the fatal-error gate reads a plain local, not a query flag —
	// QueryDisplay owns the loading/error/data rendering below.
	const settingsError = query.error;
	if (settingsError !== null && shouldLogoutForFailure(settingsError)) {
		return <LogoutRedirect />;
	}

	const renderSettingsErrorSlot = (
		<Card>
			<CardHeader>
				<CardTitle>{t('common:organization-details')}</CardTitle>
			</CardHeader>
			<CardContent>
				<ErrorStateSurface
					icon={IconAlertCircle}
					title={t('failed-to-load-settings')}
					description={t('failed-to-load-settings-description')}
					testId="tenant-settings-general-error"
					actions={
						<Button
							variant="default"
							type="button"
							onClick={() => void refetch()}
						>
							{t('common:retry')}
						</Button>
					}
				/>
			</CardContent>
		</Card>
	);

	return (
		<div className="space-y-5" data-testid="tenant-settings-general-page">
			<WorkspacePageHeader titleKey="general" />

			<QueryDisplay
				query={query}
				LoadingSlot={
					<>
						{IDENTITY_LOADING_SLOT}
						{REGIONAL_LOADING_SLOT}
					</>
				}
				ErrorSlot={renderSettingsErrorSlot}
			>
				{() => (
					<>
						<SettingsGeneralIdentityCard
							t={t}
							serverError={serverError}
							methods={methods}
							onSubmit={onSubmit}
							isSubmittingForm={isSubmittingForm}
						/>
						<SettingsGeneralRegionalCard
							t={t}
							methods={methods}
							onSubmit={onSubmit}
							isSubmittingForm={isSubmittingForm}
							localeOptions={localeOptions}
							timezoneOptions={timezoneOptions}
						/>
						<SettingsGeneralDangerCard t={t} />
					</>
				)}
			</QueryDisplay>
			<LeaveGuardDialog blocker={blocker} />
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant/settings/')({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'settings', to: '/tenant/settings' },
			{ kind: 'label', labelKey: 'general' },
		],
		i18nNamespaces: ['settings'],
	},
	loader: ({ context }) => {
		const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
		if (tenantId === null) {
			return;
		}
		preloadRouteQueries(
			context.queryClient,
			tenantSettingsGeneralQueries({ tenantId }),
		);
	},
	component: TenantSettingsGeneralPage,
});
