import {
	IconArchiveOff,
	IconPlayerPause,
	IconRefresh,
	IconTrash,
	type TablerIcon,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { confirmToneForVariant } from '~/components/ui/confirm-tone';
import {
	DropdownMenuItem,
	DropdownMenuSeparator,
} from '~/components/ui/dropdown-menu';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import {
	invalidateStaffTenants,
	type StaffTenantRow,
	useDeleteStaffTenantMutation,
	useReactivateStaffTenantMutation,
	useRestoreStaffTenantMutation,
	useSuspendStaffTenantMutation,
} from '~/lib/query/staff-tenants';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

export type PendingLifecycleAction =
	| 'suspend'
	| 'reactivate'
	| 'delete'
	| 'restore'
	| null;

/** The staff permission that gates restoring an archived organisation. */
export const TENANT_RESTORE_PERMISSION = 'staff.tenants.restore';

const TENANT_STATUS_ACTIVE = 'Active';
const TENANT_STATUS_SUSPENDED = 'Suspended';

type Translate = (key: string, options?: Record<string, unknown>) => string;

type LifecycleAction = {
	/** Whether the row offers this action at all. */
	eligible: boolean;
	/** The dropdown entry; rendered inside the menu. */
	menuItem: ReactNode;
	/** The confirmation; rendered OUTSIDE the menu so it survives its closing. */
	dialog: ReactNode;
};

const menuItems = (action: LifecycleAction) =>
	action.eligible ? action.menuItem : null;

type LifecycleActionSpec = {
	tenant: StaffTenantRow;
	eligible: boolean;
	label: string;
	icon: TablerIcon;
	tone: 'default' | 'destructive';
	title: string;
	description: string;
	/** Shown when the call fails; the global handler is off for this action. */
	failureMessage?: string;
	run: () => Promise<void>;
	isPending: boolean;
	onSessionExpired: () => void;
};

/**
 * One lifecycle action = one menu entry + one confirmation dialog + one run
 * (command pattern). The four actions below only differ by their spec, so
 * each stays tiny and owns its own eligibility.
 */
const useLifecycleAction = (spec: LifecycleActionSpec): LifecycleAction => {
	const queryClient = useQueryClient();
	const [isOpen, setIsOpen] = useState(false);
	const Icon = spec.icon;

	const perform = async () => {
		try {
			await spec.run();
		} catch (error) {
			setIsOpen(false);
			if (shouldLogoutForFailure(error)) {
				spec.onSessionExpired();
				return;
			}
			if (spec.failureMessage !== undefined) {
				const message = getFailureMessage(toApiFailure(error), {
					fallback: spec.failureMessage,
				});
				// An aborted request resolves to an empty message: it stays silent,
				// never an empty error toast.
				if (message) {
					toastLocalMutationResult.error(message);
				}
			}
			return;
		}

		setIsOpen(false);
		await invalidateStaffTenants(queryClient);
	};

	return {
		eligible: spec.eligible,
		menuItem: (
			<DropdownMenuItem
				variant={spec.tone}
				disabled={spec.isPending}
				onClick={() => setIsOpen(true)}
			>
				<Icon />
				{spec.label}
			</DropdownMenuItem>
		),
		dialog: (
			<ConfirmDialog
				isOpen={isOpen}
				title={spec.title}
				description={spec.description}
				confirmLabel={spec.label}
				isPending={spec.isPending}
				tone={confirmToneForVariant(spec.tone)}
				onConfirm={() => void perform()}
				onOpenChange={setIsOpen}
			/>
		),
	};
};

type ActionProps = {
	tenant: StaffTenantRow;
	mayRestore: boolean;
	t: Translate;
	onSessionExpired: () => void;
};

const isLive = (tenant: StaffTenantRow) => tenant.deletedAt === null;

const useSuspendAction = ({ tenant, t, onSessionExpired }: ActionProps) => {
	const mutation = useSuspendStaffTenantMutation();
	return useLifecycleAction({
		tenant,
		eligible: isLive(tenant) && tenant.status === TENANT_STATUS_ACTIVE,
		label: t('suspend'),
		icon: IconPlayerPause,
		tone: 'destructive',
		title: t('suspend-tenant'),
		description: t('suspend-tenant-confirm', { name: tenant.name }),
		run: async () => {
			await mutation.mutateAsync({ tenantId: tenant.id });
		},
		isPending: mutation.isPending,
		onSessionExpired,
	});
};

const useReactivateAction = ({ tenant, t, onSessionExpired }: ActionProps) => {
	const mutation = useReactivateStaffTenantMutation();
	return useLifecycleAction({
		tenant,
		eligible: isLive(tenant) && tenant.status === TENANT_STATUS_SUSPENDED,
		label: t('reactivate'),
		icon: IconRefresh,
		tone: 'default',
		title: t('reactivate-tenant'),
		description: t('reactivate-tenant-confirm', { name: tenant.name }),
		run: async () => {
			await mutation.mutateAsync({ tenantId: tenant.id });
		},
		isPending: mutation.isPending,
		onSessionExpired,
	});
};

const useDeleteAction = ({ tenant, t, onSessionExpired }: ActionProps) => {
	const mutation = useDeleteStaffTenantMutation();
	return useLifecycleAction({
		tenant,
		eligible: isLive(tenant) && tenant.status === TENANT_STATUS_SUSPENDED,
		label: t('delete'),
		icon: IconTrash,
		tone: 'destructive',
		title: t('confirm-delete-tenant-title'),
		description: t('confirm-delete-tenant-message'),
		run: async () => {
			await mutation.mutateAsync({ tenantId: tenant.id });
		},
		isPending: mutation.isPending,
		onSessionExpired,
	});
};

const useRestoreAction = ({
	tenant,
	mayRestore,
	t,
	onSessionExpired,
}: ActionProps) => {
	const mutation = useRestoreStaffTenantMutation();
	return useLifecycleAction({
		tenant,
		eligible: !isLive(tenant) && mayRestore,
		label: t('restore'),
		icon: IconArchiveOff,
		tone: 'default',
		title: t('restore-tenant'),
		description: t('restore-tenant-confirm', { name: tenant.name }),
		failureMessage: t('tenant-restore-failure'),
		run: async () => {
			await mutation.mutateAsync({ tenantId: tenant.id });
		},
		isPending: mutation.isPending,
		onSessionExpired,
	});
};

/**
 * A tenant row's lifecycle actions: suspend an active tenant, reactivate or
 * delete a suspended one, restore an archived one (permission-gated); a row
 * with none shows an em dash. An archived row only offers a restore.
 */
export const TenantLifecycleActionsCell = ({
	tenant,
	mayRestore,
	onSessionExpired,
}: {
	tenant: StaffTenantRow;
	/** The caller holds `TENANT_RESTORE_PERMISSION` (read once by the page). */
	mayRestore: boolean;
	onSessionExpired: () => void;
}) => {
	const { t } = useTranslation('common');
	const props = { tenant, mayRestore, t, onSessionExpired };
	const restore = useRestoreAction(props);
	const reactivate = useReactivateAction(props);
	const suspend = useSuspendAction(props);
	const remove = useDeleteAction(props);
	const actions = [restore, reactivate, suspend, remove];

	if (!actions.some((action) => action.eligible)) {
		return (
			<span className="text-muted-foreground">
				<span aria-hidden="true">—</span>
				<span className="sr-only">{t('no-lifecycle-actions')}</span>
			</span>
		);
	}

	return (
		<div className="flex flex-col items-center gap-1">
			<DataTableRowActions
				ariaLabel={t('actions-for', { name: tenant.name })}
				testId={`staff-tenants-table-actions-${tenant.id}`}
			>
				{menuItems(restore)}
				{menuItems(reactivate)}
				{reactivate.eligible ? <DropdownMenuSeparator /> : null}
				{menuItems(suspend)}
				{menuItems(remove)}
			</DataTableRowActions>
			{restore.dialog}
			{reactivate.dialog}
			{suspend.dialog}
			{remove.dialog}
		</div>
	);
};
