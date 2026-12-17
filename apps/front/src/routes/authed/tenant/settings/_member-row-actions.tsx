import {
	IconBan,
	IconDots,
	IconLogout,
	IconRefresh,
	type TablerIcon,
} from '@tabler/icons-react';
import {
	createContext,
	type ReactNode,
	useContext,
	useId,
	useMemo,
	useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { Button } from '~/components/ui/button';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	DropdownMenuItem,
	DropdownMenuSeparator,
} from '~/components/ui/dropdown-menu';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '~/components/ui/tooltip';
import {
	useTenantMemberActionMutations,
	type TenantMemberActionVariables,
} from '~/lib/query/tenant-members';

import {
	getMemberActionAvailability,
	isSelf,
	type Availability,
	type MemberActionKind,
	type MemberActor,
	type MemberTarget,
} from './_member-action-availability';

/** Strategy table: what differs per action is data, the flow is written once. */
const ACTIONS = {
	suspend: {
		icon: IconBan,
		labelKey: 'common:suspend',
		titleKey: 'member-suspend-title',
		descriptionKey: 'member-suspend-description',
		tone: 'danger',
	},
	reactivate: {
		icon: IconRefresh,
		labelKey: 'common:reactivate',
		titleKey: 'member-reactivate-title',
		descriptionKey: 'member-reactivate-description',
		tone: 'primary',
	},
	remove: {
		icon: IconLogout,
		labelKey: 'common:remove-user-from-tenant',
		titleKey: 'member-remove-title',
		descriptionKey: 'member-remove-description',
		tone: 'danger',
	},
} as const satisfies Record<
	MemberActionKind,
	{
		icon: TablerIcon;
		labelKey: string;
		titleKey: string;
		descriptionKey: string;
		tone: 'danger' | 'primary';
	}
>;

type MemberRowActionsContextValue = {
	availability: Availability;
	request: (action: MemberActionKind) => void;
	isPending: boolean;
};

const MemberRowActionsContext =
	createContext<MemberRowActionsContextValue | null>(null);

const useMemberRowActions = () => {
	const value = useContext(MemberRowActionsContext);
	if (value === null) {
		throw new Error(
			'MemberRowActions.* must be rendered inside MemberRowActions',
		);
	}
	return value;
};

/** The own row: a disabled trigger that says why, like the design. */
const SelfRowHint = ({ name }: { name: string }) => {
	const { t } = useTranslation('common');
	const { t: tSettings } = useTranslation('settings');
	const hintId = useId();
	const hint = tSettings('member-self-action-hint');
	const hintId = useId();
	const hint = tSettings('member-self-action-hint');

	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label={t('actions-for', { name })}
						aria-disabled
						aria-describedby={hintId}
						className="publy-row-action-trigger text-muted-foreground aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
					/>
				}
			>
				<IconDots className="size-4" />
				{/* The tooltip is not an accessible description: say why here too. */}
				<span id={hintId} className="sr-only">
					{hint}
				</span>
			</TooltipTrigger>
			<TooltipContent>{hint}</TooltipContent>
		</Tooltip>
	);
};

const MemberActionDialog = ({
	action,
	name,
	tenantName,
	isPending,
	onConfirm,
	onClose,
}: {
	action: MemberActionKind | null;
	name: string;
	tenantName: string | null;
	isPending: boolean;
	onConfirm: () => void;
	onClose: () => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	// Keep the last copy while the dialog animates out.
	const [shown, setShown] = useState<MemberActionKind>('suspend');
	if (action !== null && action !== shown) {
		setShown(action);
	}
	const copy = ACTIONS[shown];
	const values = {
		name,
		tenant: tenantName ?? t('settings:member-action-this-organization'),
	};

	return (
		<ConfirmDialog
			isOpen={action !== null}
			title={t(copy.titleKey, values)}
			description={t(copy.descriptionKey, values)}
			confirmLabel={t(copy.labelKey)}
			tone={copy.tone}
			isPending={isPending}
			onConfirm={onConfirm}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					onClose();
				}
			}}
		/>
	);
};

/**
 * Row menu of the members table (compound component): the root owns the menu,
 * the confirmation and the mutations; each `MemberRowActions.Suspend/Reactivate/Remove` is one
 * entry and hides itself when the actor cannot use it, so another entry
 * (change roles) is added by composition, not by an option here.
 */
export const MemberRowActions = ({
	tenantId,
	tenantName,
	member,
	actor,
	children,
}: {
	tenantId: string;
	tenantName: string | null;
	member: MemberTarget;
	actor: MemberActor;
	children: ReactNode;
}) => {
	const { t } = useTranslation('common');
	const [pending, setPending] = useState<MemberActionKind | null>(null);
	const mutations = useTenantMemberActionMutations();
	const availability = getMemberActionAvailability(member, actor);
	const { suspend, reactivate, remove } = availability;
	const isPending = Object.values(mutations).some((m) => m.isPending);
	const contextValue = useMemo(
		() => ({
			availability: { suspend, reactivate, remove },
			request: setPending,
			isPending,
		}),
		[suspend, reactivate, remove, isPending],
	);

	if (isSelf(member, actor)) {
		return <SelfRowHint name={member.displayName} />;
	}
	if (!Object.values(availability).includes(true)) {
		return null;
	}

	const confirm = () => {
		if (pending === null) {
			return;
		}
		const variables: TenantMemberActionVariables = {
			tenantId,
			userId: member.id,
		};
		// Failures are toasted by the MutationCache (the API cause); the dialog
		// closes either way so the row can be retried from the menu.
		mutations[pending].mutate(variables, { onSettled: () => setPending(null) });
	};

	return (
		<MemberRowActionsContext.Provider value={contextValue}>
			<DataTableRowActions
				ariaLabel={t('actions-for', { name: member.displayName })}
				testId={`tenant-member-actions-${member.id}`}
			>
				{children}
			</DataTableRowActions>
			<MemberActionDialog
				action={pending}
				name={member.displayName}
				tenantName={tenantName}
				isPending={isPending}
				onConfirm={confirm}
				onClose={() => setPending(null)}
			/>
		</MemberRowActionsContext.Provider>
	);
};

const memberRowAction = (action: MemberActionKind) => () => {
	const { t } = useTranslation();
	const { availability, request, isPending } = useMemberRowActions();
	if (!availability[action]) {
		return null;
	}
	const { icon: Icon, labelKey } = ACTIONS[action];

	return (
		<DropdownMenuItem
			variant={action === 'remove' ? 'destructive' : undefined}
			disabled={isPending}
			data-testid={`tenant-member-action-${action}`}
			onClick={() => request(action)}
		>
			<Icon className="size-[15px]" />
			{t(labelKey)}
		</DropdownMenuItem>
	);
};

/** Rule before the destructive entry, only when something precedes it. */
const MemberRowSeparator = () => {
	const { availability } = useMemberRowActions();

	if (
		!availability.remove ||
		!(availability.suspend || availability.reactivate)
	) {
		return null;
	}
	return <DropdownMenuSeparator />;
};

MemberRowActions.Suspend = memberRowAction('suspend');
MemberRowActions.Reactivate = memberRowAction('reactivate');
MemberRowActions.Remove = memberRowAction('remove');
MemberRowActions.Separator = MemberRowSeparator;
