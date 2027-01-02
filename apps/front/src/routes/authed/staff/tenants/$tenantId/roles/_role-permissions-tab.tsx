import { type ReactNode, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FormActionBar, ShortOnPhone } from '~/components/field/form-layout';
import { EditablePermissionMatrix } from '~/components/permissions/editable-permission-matrix';
import { PermissionMatrix as Matrix } from '~/components/permissions/permission-matrix';
import { Button } from '~/components/ui/button';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import type { PermissionGroup } from '~/lib/permissions/permission-group-columns';
import { StaffRightsPending } from '~/lib/permissions/staff-rights-pending';
import {
	STAFF_TENANT_ROLE_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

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
	groups: PermissionGroup[];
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
				{getLocalizedFailureMessage(toApiFailure(error), {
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
	permissionGroups: PermissionGroup[];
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
	const rights = useStaffRights();
	const mayUpdate = rights.can(STAFF_TENANT_ROLE_PERMISSION.update);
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
	// A phone shows only the count; screen readers and sm+ get the detail.
	const permissionsStatusText = isDirty ? (
		<>
			{t('permissions-unsaved-changes', { count: changeCount })}
			<span className="max-sm:sr-only">{changeSummarySuffix}</span>
		</>
	) : (
		t('permissions-no-unsaved-changes')
	);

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
				<Matrix.FullAccessNote data-testid="role-full-access-note" />
			</div>
		);
	}

	// The rights decide what the matrix offers: it appears once they are known.
	if (!rights.isReady) {
		return <StaffRightsPending rights={rights} />;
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
				<p className="publy-type-helper">
					{mayUpdate
						? t('role-permissions-subtitle')
						: t('common:role-unavailable-for-you')}
				</p>
			</div>

			<CatalogBody
				isPending={isCatalogPending}
				isError={isCatalogError}
				error={catalogError}
				groups={permissionGroups}
			>
				<EditablePermissionMatrix
					groups={permissionGroups}
					value={[...stagedKeys]}
					baselineValue={[...baselineKeys]}
					disabled={!mayUpdate}
					isSaving={isSaving}
					onChange={setPermissionsStaged}
				/>
			</CatalogBody>

			{saveErrorText ? (
				<p className="text-sm text-destructive" role="alert">
					{saveErrorText}
				</p>
			) : null}

			{mayUpdate ? (
				<>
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
							<ShortOnPhone short={t('discard-short')}>
								{t('discard')}
							</ShortOnPhone>
						</Button>
						<Button
							type="button"
							onClick={onSaveClick}
							disabled={isSaving || !isDirty}
							loading={isSaving}
						>
							<ShortOnPhone short={t('common:save-short')}>
								{t('common:save-changes')}
							</ShortOnPhone>
						</Button>
					</FormActionBar>
				</>
			) : null}
		</div>
	);
};
