import { IconShieldLock } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { StateSurface } from '~/components/ui/state-surface';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import { currentUserApi } from '~/lib/query/auth';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	tenantsForPickerQueryOptions,
	useResolvedWorkspaceTenantId,
} from '~/lib/query/tenants-for-picker';

import { WorkspacePageHeader, ReadOnlyBadge } from '../_workspace-page-parts';
import { ChangePasswordCard } from './_password-card';
import {
	CHANGE_PASSWORD_DEFAULTS,
	type ChangePasswordValues,
	getChangePasswordSchema,
} from './_password-form';
import { useChangePassword } from './_use-change-password';

/** The picker `useResolvedWorkspaceTenantId` reads, and the signed-in user
 * whose e-mail names the account to a password manager. */
const accountSecurityQueries = () => ({
	me: { options: currentUserApi.me, variables: {} },
	picker: { options: tenantsForPickerQueryOptions, variables: {} },
});

/**
 * Account security: a working password change (`POST /account/password`) and
 * an honest coming-later state for active sessions, which have no API yet.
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
			<WorkspacePageHeader titleKey="security" />

			<ChangePasswordCard
				methods={methods}
				onSubmit={onSubmit}
				isPending={isPending}
			/>

			<Card>
				<CardHeader>
					<CardTitle>{t('active-sessions')}</CardTitle>
					<ReadOnlyBadge />
				</CardHeader>
				<CardContent>
					<StateSurface
						icon={IconShieldLock}
						title={t('active-sessions-coming-later-title')}
						description={t('active-sessions-coming-later-description')}
						testId="tenant-account-sessions-empty"
					/>
				</CardContent>
			</Card>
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
			preloadRouteQueries(context.queryClient, accountSecurityQueries());
		},
		component: AccountSecurityPage,
	},
);
