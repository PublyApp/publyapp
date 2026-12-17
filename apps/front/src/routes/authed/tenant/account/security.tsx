import { createFileRoute } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import { currentUserApi } from '~/lib/query/auth';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import { tenantAccountSessionsApi } from '~/lib/query/tenant-account-sessions';
import {
	resolveWorkspaceTenantIdFromCache,
	tenantsForPickerQueryOptions,
	useResolvedWorkspaceTenantId,
} from '~/lib/query/tenants-for-picker';

import { WorkspacePageHeader } from '../_workspace-page-parts';
import { ChangePasswordCard } from './_password-card';
import {
	CHANGE_PASSWORD_DEFAULTS,
	type ChangePasswordValues,
	getChangePasswordSchema,
} from './_password-form';
import { SessionsCard } from './_sessions-card';
import { useChangePassword } from './_use-change-password';

/** The own-sessions list, the signed-in user whose e-mail names the account to
 * a password manager, and the picker `useResolvedWorkspaceTenantId` reads. */
const accountSecurityQueries = ({ tenantId }: { tenantId: string }) => ({
	sessions: {
		options: tenantAccountSessionsApi.sessions,
		variables: { tenantId },
	},
	// No variables, like the hook: `{}` would warm a different cache key.
	me: { options: currentUserApi.me, variables: undefined },
	picker: { options: tenantsForPickerQueryOptions, variables: {} },
});

/**
 * Account security: a working password change (`POST /account/password`) and
 * the signed-in user's own sessions, listed and closable (`/account/sessions`).
 */
const AccountSecurityPage = () => {
	const { t } = useTranslation(['account', 'common']);
	const tenantId = useResolvedWorkspaceTenantId();
	const resolver = useLanguageKeyedZodResolver<ChangePasswordValues>(
		getChangePasswordSchema,
		['account', 'common'],
	);
	const methods = useForm<ChangePasswordValues>({
		resolver,
		defaultValues: CHANGE_PASSWORD_DEFAULTS,
	});
	const { onSubmit, shouldLogout, isPending } = useChangePassword(
		methods,
		tenantId,
	);

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<div className="space-y-5" data-testid="tenant-account-security-page">
			<WorkspacePageHeader
				titleKey="security"
				description={t('security-page-description')}
			/>

			<ChangePasswordCard
				methods={methods}
				onSubmit={onSubmit}
				isPending={isPending}
			/>

			<SessionsCard tenantId={tenantId} />
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant/account/security')(
	{
		staticData: {
			crumbs: () => [
				{ kind: 'label', labelKey: 'account-settings', to: '/tenant/account' },
				{ kind: 'label', labelKey: 'security' },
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
				accountSecurityQueries({ tenantId }),
			);
		},
		component: AccountSecurityPage,
	},
);
