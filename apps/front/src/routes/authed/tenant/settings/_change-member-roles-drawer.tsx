import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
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

import { MemberRolesField } from './_member-roles-field';

type ChangeRolesFormValues = { roles: RolePickerOption[] };

/** The member's current roles as picker options (names and ids share an order). */
const toRoleOptions = (member: StaffTenantUserRow): RolePickerOption[] =>
	member.roleIds.map((id, index) => ({
		id,
		label: member.roles[index] ?? id,
		description: null,
	}));

type DrawerSession = { member: StaffTenantUserRow; generation: number };

/** What the drawer shows: the member being edited, kept while the drawer
 * closes, and a new `generation` each time it opens, so the form restarts from
 * the member's current roles instead of the last unsaved draft. */
const useDrawerSession = (member: StaffTenantUserRow | null) => {
	const [session, setSession] = useState<DrawerSession | null>(null);
	const [wasOpen, setWasOpen] = useState(false);
	const isOpen = member !== null;

	if (isOpen !== wasOpen) {
		setWasOpen(isOpen);
		if (member !== null) {
			setSession({ member, generation: (session?.generation ?? 0) + 1 });
		}
	}

	return { session, isOpen };
};

/** Right drawer (bottom sheet on mobile): one member's WHOLE role set, saved
 * in one call. Open state lives in the URL (`?roles=<userId>`), owned by the
 * page: it passes the member, or null when closed. */
export const ChangeMemberRolesDrawer = ({
	member,
	...props
}: {
	member: StaffTenantUserRow | null;
	tenantId: string;
	tenantName: string;
	isOwnRow: boolean;
	isActorFullAccess: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const { session, isOpen } = useDrawerSession(member);

	if (session === null) {
		return null;
	}

	return (
		<ChangeRolesForm
			key={session.generation}
			member={session.member}
			isOpen={isOpen}
			{...props}
		/>
	);
};

const ChangeRolesForm = ({
	member,
	tenantId,
	tenantName,
	isOwnRow,
	isActorFullAccess,
	isOpen,
	onOpenChange,
}: {
	member: StaffTenantUserRow;
	tenantId: string;
	tenantName: string;
	isOwnRow: boolean;
	isActorFullAccess: boolean;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const [isDiscardOpen, setIsDiscardOpen] = useState(false);
	const change = useTenantChangeRolesMutation(isOwnRow);
	const methods = useForm<ChangeRolesFormValues>({
		resolver: zodResolver(
			z.object({
				roles: z
					.array(z.custom<RolePickerOption>())
					.min(1, { message: t('member-roles-required') }),
			}),
		),
		defaultValues: { roles: toRoleOptions(member) },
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
			});
		} catch {
			// The refusal is toasted with its API cause by the MutationCache;
			// the drawer stays open so the roles can be adjusted.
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
