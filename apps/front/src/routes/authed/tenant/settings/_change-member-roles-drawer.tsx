import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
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
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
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
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import { useTenantChangeRolesMutation } from '~/lib/query/tenant-members';
import { displayRoleName } from '~/lib/roles/display-role';

import {
	type ChangeRolesMessages,
	isRolesChangedMeanwhile,
	showChangeRolesFailure,
} from './_change-roles-failure';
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

const hasSameRoles = (a: RolePickerOption[], b: RolePickerOption[]) =>
	a.length === b.length && a.every((role) => b.some((o) => o.id === role.id));

type DrawerSession = { member: StaffTenantUserRow; generation: number };

/** What the drawer shows. `userId` is the URL's `?roles=`; `member` is that
 * member's roster row when the actor may change it, else null. A session starts
 * when the row is first found and then keeps its own copy of it: a background
 * refetch that moves the member off the page never closes (or empties) a drawer
 * being edited. A new `generation` per opening restarts the form from the
 * member's current roles. A request that cannot be served (member not on the
 * loaded page, gone, or not editable by this actor) is reported once, as soon
 * as the roster is loaded, so the URL is cleaned and nothing opens later. */
const useDrawerSession = ({
	userId,
	member,
	isRosterReady,
	onUnavailable,
}: {
	userId: string | undefined;
	member: StaffTenantUserRow | null;
	isRosterReady: boolean;
	onUnavailable: () => void;
}) => {
	const [session, setSession] = useState<DrawerSession | null>(null);
	const [servedId, setServedId] = useState<string | undefined>(undefined);
	const reportedId = useRef<string | undefined>(undefined);

	if (userId !== servedId) {
		if (userId === undefined) {
			setServedId(undefined);
		} else if (member !== null) {
			setServedId(userId);
			setSession({ member, generation: (session?.generation ?? 0) + 1 });
		}
	}

	const isUnavailable =
		userId !== undefined &&
		servedId !== userId &&
		isRosterReady &&
		member === null;
	useEffect(() => {
		if (!isUnavailable) {
			reportedId.current = undefined;
		} else if (reportedId.current !== userId) {
			reportedId.current = userId;
			onUnavailable();
		}
	}, [isUnavailable, userId, onUnavailable]);

	return { session, isOpen: userId !== undefined && servedId === userId };
};

/** Right drawer (bottom sheet on mobile): one member's WHOLE role set, saved
 * in one call. Open state lives in the URL (`?roles=<userId>`), owned by the
 * page, which passes that id and the member's roster row (see the session hook). */
export const ChangeMemberRolesDrawer = ({
	userId,
	member,
	isRosterReady,
	onUnavailable,
	...props
}: {
	userId: string | undefined;
	member: StaffTenantUserRow | null;
	isRosterReady: boolean;
	onUnavailable: () => void;
	tenantId: string;
	tenantName: string;
	actorUserId: string;
	isActorFullAccess: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const { session, isOpen } = useDrawerSession({
		userId,
		member,
		isRosterReady,
		onUnavailable,
	});

	if (session === null) {
		return null;
	}

	return (
		<ChangeRolesForm
			key={session.generation}
			member={session.member}
			liveMember={member}
			isOpen={isOpen}
			{...props}
		/>
	);
};

const ChangeRolesForm = ({
	member,
	liveMember,
	tenantId,
	tenantName,
	actorUserId,
	isActorFullAccess,
	isOpen,
	onOpenChange,
}: {
	/** The row the drawer opened on. */
	member: StaffTenantUserRow;
	/** The same member as the roster shows it now (null when off the loaded page). */
	liveMember: StaffTenantUserRow | null;
	tenantId: string;
	tenantName: string;
	actorUserId: string;
	isActorFullAccess: boolean;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const [isDiscardOpen, setIsDiscardOpen] = useState(false);
	// The roles this form started from, sent with the save: the API refuses it if they moved.
	const [baseline, setBaseline] = useState(() => toRoleOptions(member, t));
	const [isOutdated, setIsOutdated] = useState(false);
	const change = useTenantChangeRolesMutation(actorUserId);
	const methods = useForm<ChangeRolesFormValues>({
		resolver: zodResolver(
			z.object({
				roles: z
					.array(z.custom<RolePickerOption>())
					.min(1, { message: t('member-roles-required') }),
			}),
		),
		defaultValues: { roles: baseline },
	});
	const { isDirty } = methods.formState;
	const messages: ChangeRolesMessages = {
		roleGone: t('member-roles-gone'),
		notMember: t('member-roles-not-member'),
		notAllowed: t('member-roles-forbidden'),
		tooManyRoles: (max) => t('member-roles-limit', { max }),
		tooManyRolesUnknown: t('member-roles-limit-unknown'),
		lastOwner: t('member-roles-last-owner'),
	};

	// After a refusal for outdated roles, take the roster's fresh ones once it has refetched.
	if (isOutdated && liveMember !== null) {
		const fresh = toRoleOptions(liveMember, t);
		if (!hasSameRoles(fresh, baseline)) {
			setIsOutdated(false);
			setBaseline(fresh);
		}
	}
	useEffect(() => {
		methods.reset({ roles: baseline });
	}, [baseline, methods]);

	// Escape, the backdrop, Cancel and the close button all come through here.
	const requestClose = (next: boolean) => {
		if (next || !isDirty) {
			onOpenChange(next);
			return;
		}
		setIsDiscardOpen(true);
	};

	const onSubmit = methods.handleSubmit(async ({ roles }) => {
		try {
			await change.mutateAsync({
				tenantId,
				userId: member.id,
				roleIds: roles.map((role) => role.id),
				expectedRoleIds: baseline.map((role) => role.id),
			});
		} catch (error) {
			// The drawer stays open so the roles can be adjusted.
			setIsOutdated(isRolesChangedMeanwhile(error));
			showChangeRolesFailure(error, messages);
			return;
		}
		onOpenChange(false);
	});

	return (
		<Drawer open={isOpen} onOpenChange={requestClose}>
			<DrawerContent data-testid="change-member-roles-drawer">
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
							isActorFullAccess={isActorFullAccess}
							hint={t('member-roles-required')}
						/>
					</DrawerBody>
					<DrawerFooter>
						<Button
							type="button"
							variant="ghost"
							onClick={() => requestClose(false)}
						>
							{t('common:cancel')}
						</Button>
						<Button type="submit" loading={change.isPending}>
							{t('common:save')}
						</Button>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
			<ConfirmDialog
				isOpen={isDiscardOpen}
				title={t('common:unsaved-changes-dialog-title')}
				description={t('common:unsaved-changes-dialog-description')}
				confirmLabel={t('common:leave-page')}
				tone="danger"
				onOpenChange={setIsDiscardOpen}
				onConfirm={() => {
					setIsDiscardOpen(false);
					onOpenChange(false);
				}}
			/>
		</Drawer>
	);
};
