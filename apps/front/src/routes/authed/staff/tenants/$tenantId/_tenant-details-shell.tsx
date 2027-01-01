import { Tabs } from '@radandevist/radan-ui/tabs';
import {
	IconAlertCircle,
	IconArrowLeft,
	IconPencil,
	IconSearchOff,
} from '@tabler/icons-react';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { View403 } from '~/components/error-views/View403';
import { buttonVariants } from '~/components/ui/button.variants';
import { CopyButton } from '~/components/ui/copy-button';
import { BrandTile } from '~/components/ui/initials-avatar';
import { LoadingSpinner } from '~/components/ui/loading-spinner';
import { StatusPill } from '~/components/ui/product-page';
import { classifyRouteFailure } from '~/lib/api-failure/classify-route-failure';
import {
	STAFF_TENANT_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import type { StaffTenantDetails } from '~/lib/query/staff-tenants';
import { formatTenantStatusLabel, tenantStatusTone } from '~/lib/tenant-status';
import { cn } from '~/lib/utils';

export {
	tenantUserAccessChipClassName,
	formatDateTime,
	formatShortDate,
	formatMonthYear,
	getRelativeTimeParts,
} from './_tenant-display';

import { formatMonthYear } from './_tenant-display';

export const DetailItem = ({
	label,
	value,
}: {
	label: string;
	value: string;
}) => (
	<div className="rounded-[14px] bg-card p-4 shadow-[var(--publy-shadow-ring)]">
		<p className="publy-type-metadata-label">{label}</p>
		<p className="mt-1.5 truncate text-[13px] font-medium text-foreground">
			{value}
		</p>
	</div>
);

const TENANT_SECTION_TABS = [
	{ section: 'basics', to: '/staff/tenants/$tenantId' },
	{ section: 'roles', to: '/staff/tenants/$tenantId/roles' },
	{
		section: 'invitations',
		to: '/staff/tenants/$tenantId/invitations',
	},
	{
		section: 'activity',
		to: '/staff/tenants/$tenantId/activity',
	},
	{ section: 'users', to: '/staff/tenants/$tenantId/users' },
	{ section: 'usage', to: '/staff/tenants/$tenantId/usage' },
] as const;

export const TenantDetailsLoading = () => {
	const { t } = useTranslation('common');

	return (
		<div
			className="mx-auto flex min-h-[50vh] w-full max-w-5xl items-center justify-center px-4 py-12"
			data-testid="staff-tenant-details-loading"
		>
			<div className="flex items-center gap-3 text-sm text-muted-foreground">
				<LoadingSpinner />
				<span>{t('loading-tenant')}</span>
			</div>
		</div>
	);
};

const MissingTenantView = () => {
	const { t } = useTranslation('common');

	return (
		<AppErrorView
			icon={IconSearchOff}
			code={t('error-404-code')}
			title={t('tenant-not-found-title')}
			// #2291 M1: a 404 shows its own translated message. The API's
			// problem `detail` is English and must not leak under the French
			// title.
			description={t('tenant-not-found-description')}
			testId="staff-tenant-details-not-found"
			embedded
		/>
	);
};

export const TenantDetailsError = ({
	error,
	onRetry,
}: {
	error: unknown;
	/** Refetches the tenant query that produced this error. Omit when no
	 * retry target is available at the call site. */
	onRetry?: () => void;
}) => {
	const { t } = useTranslation('common');

	const failure = classifyRouteFailure(error);
	if (failure === 'not-found') {
		return <MissingTenantView />;
	}

	if (failure === 'forbidden') {
		return <View403 embedded />;
	}

	return (
		<AppErrorView
			icon={IconAlertCircle}
			code={t('error-500-code')}
			title={t('tenant-details-error-title')}
			description={t('tenant-details-error-description')}
			testId="staff-tenant-details-error"
			tone="danger"
			embedded

			onRetry={onRetry}
		/>
	);
};

/** 500-style view for a tenant query that succeeded but returned a payload
 * `toStaffTenantDetails` cannot interpret (missing/incomplete response).
 * Shared by the Basics/Roles/Users/Invitations tab routes so each route
 * file stays under its size budget; identical markup and i18n keys to the
 * previous per-route copies. */
export const TenantDetailsIncomplete = ({
	onRetry,
	testId = 'staff-tenant-details-error',
}: {
	onRetry: () => void;
	testId?: string;
}) => {
	const { t } = useTranslation('common');

	return (
		<AppErrorView
			icon={IconAlertCircle}
			code={t('error-500-code')}
			title={t('tenant-details-error-title')}
			description={t('tenant-response-incomplete')}
			testId={testId}
			onRetry={onRetry}
		/>
	);
};

export const TenantDetailsPageShell = ({
	tenant,
	activeSection,
	testId,
	children,
	summary,
	bodyScroll = 'page',
}: {
	tenant: StaffTenantDetails;
	activeSection:
		| 'basics'
		| 'roles'
		| 'users'
		| 'invitations'
		| 'usage'
		| 'activity';
	testId: string;
	children: ReactNode;
	/**
	 * Free-form description line rendered under the tabs. The redesigned
	 * Basics/Roles/Invitations/Users tab routes (handoff 2c/3b) get their
	 * description from the identity header's meta line and omit this prop;
	 * out-of-scope create/invite/edit routes for roles/invitations/users
	 * still pass it until their own packet restyles them.
	 */
	summary?: string;
	/**
	 * 'page' (default): the shell grows with its content and `.app-shell-main`
	 * owns scrolling — correct for card grids and free-flowing content
	 * (Basics, Roles). 'contained': the shell is height-bound to
	 * `.app-shell-main` and the tab body becomes a `min-h-0` flex column, so a
	 * `DataTable` inside it owns its own scroll instead of the page (Users,
	 * Invitations) — see docs/guides/front/conventions.md "tables own their
	 * scroll".
	 */
	bodyScroll?: 'page' | 'contained';
}) => {
	const { t, i18n } = useTranslation('common');
	const mayEdit = useStaffRights().can(STAFF_TENANT_PERMISSION.update);

	return (
		<div
			className={cn(
				'publy-detail-page flex w-full flex-col gap-5',
				bodyScroll === 'contained' && 'h-full min-h-0',
			)}
			data-body-scroll={bodyScroll}
			data-testid={testId}
		>
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
				<Link to="/staff/tenants" className="publy-back-link">
					<IconArrowLeft aria-hidden="true" className="size-3" />
					{t('back-to-staff-tenants')}
				</Link>
			</div>

			<header className="flex shrink-0 flex-wrap items-start justify-between gap-4 max-sm:flex-col max-sm:items-stretch">
				<div className="flex min-w-0 flex-1 items-start gap-4">
					<BrandTile name={tenant.name} logoUrl={tenant.logoUrl} />
					<div className="min-w-0 space-y-1">
						<div className="flex flex-wrap items-center gap-2">
							<h1 className="publy-tenant-identity-name">{tenant.name}</h1>
							<StatusPill tone={tenantStatusTone(tenant.status)}>
								{tenant.status
									? formatTenantStatusLabel(tenant.status, t)
									: t('unknown')}
							</StatusPill>
						</div>
						<p className="publy-tenant-identity-meta flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5">
							<span className="publy-tenant-identity-meta-prefix shrink-0 whitespace-nowrap">
								publyapp.com/
							</span>
							<span className="publy-tenant-identity-meta-code min-w-0 max-w-full truncate whitespace-nowrap">
								{/* data-honesty-ignore: tenant code is a documented OPTIONAL field — a tenant without an assigned workspace slug has none, this is not fabricated identity data */}
								{tenant.code ?? '—'}
							</span>
							{tenant.code ? (
								<CopyButton
									value={tenant.code}
									label={t('copy-slug')}
									testId="tenant-meta-code-copy"
								/>
							) : null}
							<span className="min-w-0 max-sm:basis-full">
								<span className="max-sm:hidden">· </span>
								<span className="whitespace-nowrap">
									{t('tenant-member-count', {
										count: tenant.usersCount,
									})}
								</span>{' '}
								<span className="whitespace-nowrap">
									· {t('tenant-owner-count', { count: tenant.ownersCount })}
								</span>{' '}
								<span className="whitespace-nowrap">
									·{' '}
									{t('since-date', {
										date: formatMonthYear(tenant.createdAt, i18n.language),
									})}
								</span>
							</span>
						</p>
					</div>
				</div>

				{mayEdit ? (
					<Link
						to="/staff/tenants/$tenantId/edit"
						params={{ tenantId: tenant.id }}
						className={buttonVariants({ variant: 'outline', size: 'sm' })}
					>
						<IconPencil aria-hidden="true" className="size-4" />
						{t('edit')}
					</Link>
				) : null}
			</header>

			<Tabs value={activeSection} className="shrink-0">
				<Tabs.List
					aria-label={t('tenant-sections')}
					data-testid="tenant-sections-nav"
				>
					{TENANT_SECTION_TABS.map(({ section, to }) => (
						<Tabs.Tab
							key={section}
							value={section}
							render={
								// Sections are mutually exclusive: a tab is active only on its
								// own exact route, never because its path prefixes another
								// section (#2271 §2.7).
								<Link
									to={to}
									params={{ tenantId: tenant.id }}
									activeOptions={{ exact: true }}
								/>
							}
						>
							{t(section)}
						</Tabs.Tab>
					))}
				</Tabs.List>
			</Tabs>

			{summary ? (
				<p className="text-sm text-muted-foreground">{summary}</p>
			) : null}

			{bodyScroll === 'contained' ? (
				<div className="publy-detail-tab-body">{children}</div>
			) : (
				children
			)}
		</div>
	);
};
