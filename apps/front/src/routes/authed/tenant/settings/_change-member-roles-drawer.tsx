import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useEffectEvent, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
	MEMBER_ROW_CLASS,
	MemberIdentityBody,
} from '~/components/members/member-identity';
import { MemberStatusPill } from '~/components/members/member-status-pill';
import type { RolePickerOption } from '~/components/roles/role-picker-options';
import { Button } from '~/components/ui/button';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerForm,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
import { useIsStillOpen } from '~/lib/forms/use-is-still-open';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import { useTenantChangeRolesMutation } from '~/lib/query/tenant-members';
import { displayRoleName } from '~/lib/roles/display-role';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { MemberRolesField } from './_member-roles-field';

type ChangeRolesFormValues = { roles: RolePickerOption[] };

/** The member's current roles as picker options, named like the picker's own list. */
const toRoleOptions = (
	member: StaffTenantUserRow,
	t: (key: string) => string,
): RolePickerOption[] =>
	member.roleItems.map((role) => ({
		id: role.id,
		label: displayRoleName(role, t),
		description: null,
	}));

const roleIdsOf = (member: StaffTenantUserRow) =>
	member.roleItems.map((role) => role.id);

/** The row's « Actions » button: the menu item that opened the drawer is gone by then. */
const rowActionsButton = (memberId: string) =>
	document.querySelector<HTMLElement>(
		`[data-testid="tenant-member-actions-${memberId}"]`,
	);

type DrawerSession = { member: StaffTenantUserRow; generation: number };

/** What the drawer shows: `userId` is the URL's `?roles=`, `member` its roster
 * row when the actor may edit it. The session keeps its own copy of the row (a
 * refetch never empties a drawer being edited); a new `generation` restarts the
 * form. A request that cannot be served is reported once the roster is loaded,
 * so the URL is cleaned and nothing opens later. */
const useDrawerSession = ({
	userId,
	member,
	roster,
	onUnavailable,
}: {
	userId: string | undefined;
	member: StaffTenantUserRow | null;
	roster: 'loading' | 'ready';
	onUnavailable: () => void;
}) => {
	const [session, setSession] = useState<DrawerSession | null>(null);
	const [servedId, setServedId] = useState<string | undefined>(undefined);
	const [isOutdated, setIsOutdated] = useState(false);

	if (userId !== servedId) {
		if (userId === undefined) {
			setServedId(undefined);
		} else if (member !== null) {
			setServedId(userId);
			setSession({ member, generation: (session?.generation ?? 0) + 1 });
		}
	}
	// After a refusal for outdated roles: restart from the roster's fresh row once it has refetched.
	if (
		isOutdated &&
		session !== null &&
		member !== null &&
		roleIdsOf(member).join() !== roleIdsOf(session.member).join()
	) {
		setIsOutdated(false);
		setSession({ member, generation: session.generation + 1 });
	}

	const isUnavailable =
		userId !== undefined &&
		servedId !== userId &&
		roster === 'ready' &&
		member === null;
	const report = useEffectEvent(onUnavailable);
	useEffect(() => {
		if (isUnavailable) {
			report();
		}
	}, [isUnavailable]);

	return {
		session,
		isOpen: userId !== undefined && servedId === userId,
		markOutdated: () => setIsOutdated(true),
	};
};

type SharedProps = {
	tenantId: string;
	tenantName: string;
	actorUserId: string;
	onOpenChange: (isOpen: boolean) => void;
};

/** Right drawer (a right panel on phones too): one member's WHOLE role set, saved in
 * one call. Open state is the URL's `?roles=<userId>`, owned by the page. */
export const ChangeMemberRolesDrawer = ({
	userId,
	member,
	roster,
	onUnavailable,
	...props
}: SharedProps & {
	userId: string | undefined;
	member: StaffTenantUserRow | null;
	roster: 'loading' | 'ready';
	onUnavailable: () => void;
}) => {
	const { session, isOpen, markOutdated } = useDrawerSession({
		userId,
		member,
		roster,
		onUnavailable,
	});

	if (session === null) {
		return null;
	}

	return (
		<ChangeRolesForm
			key={session.generation}
			member={session.member}
			isOpen={isOpen}
			onOutdated={markOutdated}
			{...props}
		/>
	);
};

const ChangeRolesForm = ({
	member,
	onOutdated,
	tenantId,
	tenantName,
	actorUserId,
	isOpen,
	onOpenChange,
}: SharedProps & {
	member: StaffTenantUserRow;
	isOpen: boolean;
	/** The API refused the save: the member's roles changed since the drawer opened. */
	onOutdated: () => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const change = useTenantChangeRolesMutation(actorUserId);
	const translateResponseMessage = useResponseMessageTranslator();
	const methods = useForm<ChangeRolesFormValues>({
		resolver: zodResolver(
			z.object({
				roles: z
					.array(z.custom<RolePickerOption>())
					.min(1, { message: t('member-roles-required') }),
			}),
		),
		defaultValues: { roles: toRoleOptions(member, t) },
	});
	const isStillOpen = useIsStillOpen(isOpen);
	const guard = useUnsavedChangesGuard({
		isOpen,
		isDirty: methods.formState.isDirty,
		onOpenChange,
	});
	// Escape, the backdrop, Cancel and the cross come here; nothing closes while the save is on its way.
	const requestClose = () => {
		if (!change.isPending) {
			guard.requestClose();
		}
	};

	const onSubmit = methods.handleSubmit(async ({ roles }) => {
		try {
			await change.mutateAsync({
				tenantId,
				userId: member.id,
				roleIds: roles.map((role) => role.id),
				// The roles the form started from: the API refuses the save if they moved.
				expectedRoleIds: roleIdsOf(member),
			});
		} catch (error) {
			const failure = toApiFailure(error);
			// Other refusals are toasted by the MutationCache; 409 = roles changed since opening.
			if (failure.kind === 'problem') {
				if (failure.translationKey === 'member-roles-changed') {
					onOutdated();
				}
				// A role changed meanwhile: told on the roles field, the picks are kept.
				if (
					failure.translationKey === 'cannot-give-role-with-unheld-permissions'
				) {
					const message = getLocalizedFailureMessage(failure, {
						translate: translateResponseMessage,
						fallback: t('common:role-save-failed'),
					});
					// Left the page during the save: no field is there, so a toast.
					if (isStillOpen()) {
						methods.setError('roles', { message });
					} else {
						toastLocalMutationResult.error(message);
					}
				}
			}
			return;
		}
		// A save that ends after Back and « Leave page » must not act on the page the user is on.
		if (isStillOpen()) {
			guard.setOpen(false);
		}
	});

	return (
		<Drawer
			open={isOpen}
			onOpenChange={(next) => (next ? guard.setOpen(true) : requestClose())}
		>
			<DrawerContent
				data-testid="change-member-roles-drawer"
				finalFocus={() => rowActionsButton(member.id)}
			>
				<DrawerHeader>
					<DrawerTitle>{t('member-change-roles')}</DrawerTitle>
					<DrawerDescription>
						{member.displayName} · {tenantName}
					</DrawerDescription>
				</DrawerHeader>
				<DrawerForm methods={methods} onSubmit={onSubmit}>
					<DrawerBody>
						<div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
							<div className={MEMBER_ROW_CLASS}>
								<MemberIdentityBody
									person={member}
									avatarSize="xl"
									nameClassName="block truncate text-sm font-medium text-foreground"
								/>
							</div>
							<MemberStatusPill
								status={member.status}
								t={(key) => t(`common:${key}`)}
							/>
						</div>
						<MemberRolesField
							tenantId={tenantId}
							name="roles"
							label={t('common:roles')}
							hint={t('member-roles-required')}
						/>
					</DrawerBody>
					<DrawerFooter>
						<Button type="button" variant="outline" onClick={requestClose}>
							{t('common:cancel')}
						</Button>
						<Button
							type="submit"
							loading={change.isPending}
							disabled={!methods.formState.isDirty}
						>
							{t('common:save')}
						</Button>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
