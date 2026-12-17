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

/** Another admin changed the member's roles after the drawer opened (409, nothing written). */
const isOutdatedRefusal = (error: unknown) => {
	const failure = toApiFailure(error);

	return (
		failure.kind === 'problem' &&
		failure.translationKey === 'member-roles-changed'
	);
};

type DrawerSession = { member: StaffTenantUserRow; generation: number };

/** What the drawer shows. `userId` is the URL's `?roles=`; `member` is that
 * member's roster row when the actor may change it, else null. A session keeps
 * its own copy of the row, so a refetch that moves the member off the page never
 * closes a drawer being edited; a new `generation` (each opening, or `refresh`
 * once the roster shows other roles than the session started from) restarts the
 * form. A request that cannot be served is reported once the roster is loaded,
 * so the URL is cleaned and nothing opens later. */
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
		isRosterReady &&
		member === null;
	const report = useEffectEvent(onUnavailable);
	useEffect(() => {
		if (isUnavailable) {
			report();
		}
	}, [isUnavailable, userId]);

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
	isActorFullAccess: boolean;
	onOpenChange: (isOpen: boolean) => void;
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
}: SharedProps & {
	userId: string | undefined;
	member: StaffTenantUserRow | null;
	isRosterReady: boolean;
	onUnavailable: () => void;
}) => {
	const { session, isOpen, markOutdated } = useDrawerSession({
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
	isActorFullAccess,
	isOpen,
	onOpenChange,
}: SharedProps & {
	/** The row the drawer opened on. */
	member: StaffTenantUserRow;
	isOpen: boolean;
	/** The API refused the save: the member's roles changed since the drawer opened. */
	onOutdated: () => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const [isDiscardOpen, setIsDiscardOpen] = useState(false);
	const change = useTenantChangeRolesMutation(actorUserId);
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
	const { isDirty } = methods.formState;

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
				// The roles the form started from: the API refuses the save if they moved.
				expectedRoleIds: roleIdsOf(member),
			});
		} catch (error) {
			// The refusal is toasted with its cause by the MutationCache; the drawer stays open.
			if (isOutdatedRefusal(error)) {
				onOutdated();
			}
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
