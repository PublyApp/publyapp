import { type ReactNode, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FormActionBar } from '~/components/field/form-layout';
import { Button } from '~/components/ui/button';
import type { StaffTenantPermissionGroup } from '~/lib/query/staff-tenant-roles';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';

import { PermissionMatrix } from './_permission-matrix';
import { summarizePermissionChanges } from './_role-permissions-change-summary';
import { useRolePermissionsSave } from './_role-permissions-save-hook';

/** Loading / error / empty message, or the matrix (children) once the catalog is ready. */
const CatalogBody = ({
	isPending,
	isError,
	error,
	groups,
	children,
}: {
	isPending: boolean;
	isError: boolean;
	error: unknown;
	groups: StaffTenantPermissionGroup[];
	children: ReactNode;
}) => {
	const { t } = useTranslation('staff-tenant-roles');

	if (isPending) {
		return (
			<p className="text-sm text-muted-foreground">
				{t('common:loading-permissions')}
			</p>
		);
	}

	if (isError) {
		return (
			<p className="text-sm text-destructive" role="alert">
				{getFailureMessage(toApiFailure(error), {
					fallback: t('common:tenant-permission-catalog-load-failed'),
				})}
			</p>
		);
	}

	if (groups.length === 0) {
		return (
			<p className="text-sm text-muted-foreground">
				{t('common:no-permissions-available')}
			</p>
		);
	}

	return children;
};

export const RolePermissionsTab = ({
	tenantId,
	roleId,
	grantedKeys,
	grantedRevision,
	permissionGroups,
	isCatalogPending,
	isCatalogError,
	catalogError,
	isFullAccess,
	onDirtyChange,
	onSessionExpired,
}: {
	tenantId: string;
	roleId: string;
	/** Server-truth granted permission keys for this role. */
	grantedKeys: string[];
	/** Monotonic TanStack Query revision for the granted-key server result. */
	grantedRevision: number;
	permissionGroups: StaffTenantPermissionGroup[];
	isCatalogPending: boolean;
	isCatalogError: boolean;
	catalogError: unknown;
	/** The system role grants every permission implicitly and cannot be edited. */
	isFullAccess?: boolean;
	/** Reports staged-edit dirtiness so the page's nav guard can prompt before
	 * a tab switch / Back discards unsaved matrix changes. */
	onDirtyChange: (isDirty: boolean) => void;
	onSessionExpired: () => void;
}) => {
	const { t } = useTranslation('staff-tenant-roles');
	// The tab heading — focus lands here when the action bar (which held focus)
	// unmounts after Save/Discard, so focus never falls to <body>.
	const headingRef = useRef<HTMLHeadingElement>(null);
	const focusOnActionBarClose = (): void => {
		headingRef.current?.focus();
	};

	const {
		isSaving,
		saveErrorText,
		isDirty,
		stagedKeys,
		baselineKeys,
		setPermissionsStaged,
		onDiscardClick,
		onSaveClick,
	} = useRolePermissionsSave({
		tenantId,
		roleId,
		grantedKeys,
		grantedRevision,
		onDirtyChange,
		onSessionExpired,
		onFocusActionBarClose: focusOnActionBarClose,
	});

	const labelByKey = useMemo(() => {
		const entries = new Map<string, string>();
		for (const group of permissionGroups) {
			for (const option of group.options) {
				entries.set(option.key, option.label);
			}
		}
		return entries;
	}, [permissionGroups]);

	const { changeCount, changeSummary } = summarizePermissionChanges(
		stagedKeys,
		baselineKeys,
		labelByKey,
	);
	// Extracted from the action-bar status JSX (repo AI-agent preference:
	// avoid nested ternaries — docs/guides/ai-agent-preferences.md). The
	// dirty/clean choice and the "is there a summary to append" choice are
	// two independent decisions; keeping them as separate flat expressions
	// makes both states easier to review than one ternary nested inside
	// another.
	const changeSummarySuffix =
		changeSummary.length > 0 ? ` · ${changeSummary}` : '';
	const permissionsStatusText = isDirty
		? `${t('permissions-unsaved-changes', { count: changeCount })}${changeSummarySuffix}`
		: t('permissions-no-unsaved-changes');

	// Full access is implicit: no matrix to toggle, no action bar to save.
	if (isFullAccess) {
		return (
			<div
				className="flex flex-col gap-4"
				data-testid="staff-tenant-role-permissions-content"
			>
				<div className="flex flex-col gap-1">
					<h2
						ref={headingRef}
						tabIndex={-1}
						className="publy-type-page-title outline-none"
					>
						{t('common:permissions')}
					</h2>
					<p className="publy-type-helper">{t('role-permissions-subtitle')}</p>
				</div>
				<div
					className="flex flex-col gap-1"
					data-testid="role-full-access-note"
				>
					<p className="text-sm font-medium text-foreground">
						{t('common:full-access')}
					</p>
					<p className="text-sm text-muted-foreground">
						{t('common:system-role-full-access-description')}
					</p>
				</div>
			</div>
		);
	}

	return (
		<div
			className="flex flex-col gap-4"
			data-testid="staff-tenant-role-permissions-content"
		>
			<div className="flex flex-col gap-1">
				<h2
					ref={headingRef}
					tabIndex={-1}
					className="publy-type-page-title outline-none"
				>
					{t('common:permissions')}
				</h2>
				<p className="publy-type-helper">{t('role-permissions-subtitle')}</p>
			</div>

			<CatalogBody
				isPending={isCatalogPending}
				isError={isCatalogError}
				error={catalogError}
				groups={permissionGroups}
			>
				<PermissionMatrix
					groups={permissionGroups}
					value={[...stagedKeys]}
					baselineValue={[...baselineKeys]}
					disabled={isSaving}
					onChange={setPermissionsStaged}
				/>
			</CatalogBody>

			{saveErrorText ? (
				<p className="text-sm text-destructive" role="alert">
					{saveErrorText}
				</p>
			) : null}

			{/* Always rendered — even clean — so there is a persistent, discoverable
			Save affordance and no layout shift on the first toggle (#976). Both
			buttons gate on dirtiness instead of the bar's presence. */}
			<FormActionBar
				data-testid="permissions-action-bar"
				status={
					<span data-testid="permissions-change-status">
						{permissionsStatusText}
					</span>
				}
			>
				<Button
					type="button"
					variant="ghost"
					onClick={onDiscardClick}
					disabled={isSaving || !isDirty}
				>
					{t('discard')}
				</Button>
				<Button
					type="button"
					onClick={onSaveClick}
					disabled={isSaving || !isDirty}
					loading={isSaving}
				>
					{t('common:save-changes')}
				</Button>
			</FormActionBar>
		</div>
	);
};
