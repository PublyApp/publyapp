import { zodResolver } from '@hookform/resolvers/zod';
import { IconSend } from '@tabler/icons-react';
import type { RefObject } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Field } from '~/components/field';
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
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';
import { useFieldErrorTranslator } from '~/lib/i18n/use-field-error-translator';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import { useTenantInviteMutation } from '~/lib/query/tenant-members';

import { showInviteFailure } from './_invite-member-failure';
import { InviteRolesField } from './_invite-roles-field';

type InviteFormValues = { email: string; roles: RolePickerOption[] };

const EMPTY_FORM: InviteFormValues = { email: '', roles: [] };

/** Right drawer (bottom sheet on mobile): one e-mail and the roles to grant.
 * Open state lives in the URL (`?invite=1`), owned by the page. */
export const InviteMemberDrawer = ({
	tenantId,
	tenantName,
	isOpen,
	onOpenChange,
	finalFocusRef,
}: {
	tenantId: string;
	tenantName: string;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	finalFocusRef?: RefObject<HTMLButtonElement | null>;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const translateFieldError = useFieldErrorTranslator();
	const translateResponseMessage = useResponseMessageTranslator();
	const permissions = usePermissions();
	const canViewRoles = permissions.can(TENANT_PERMISSION.rolesView);
	const invite = useTenantInviteMutation();
	const methods = useForm<InviteFormValues>({
		resolver: zodResolver(
			z.object({
				email: z
					.string()
					.trim()
					.min(1, { message: t('common:email-required') })
					.pipe(z.email({ message: t('common:enter-valid-email-address') })),
				roles: z.array(z.custom<RolePickerOption>()),
			}),
		),
		defaultValues: EMPTY_FORM,
	});

	const guard = useUnsavedChangesGuard({
		isOpen,
		isDirty: methods.formState.isDirty,
		onOpenChange: (next) => {
			if (!next) {
				methods.reset(EMPTY_FORM);
			}
			onOpenChange(next);
		},
	});

	const onSubmit = methods.handleSubmit(async (values) => {
		try {
			await invite.mutateAsync({
				tenantId,
				email: values.email,
				roleIds: values.roles.map((role) => role.id),
			});
		} catch (error) {
			await showInviteFailure(error, {
				setEmailError: (emailError) => methods.setError('email', emailError),
				translateFieldError,
				translateResponseMessage,
				fallback: t('common:invite-tenant-user-failed'),
			});
			return;
		}
		guard.setOpen(false);
	});

	return (
		<Drawer
			open={isOpen}
			onOpenChange={(next) => {
				if (next) {
					guard.setOpen(true);
					return;
				}
				guard.requestClose();
			}}
		>
			<DrawerContent
				data-testid="invite-member-drawer"
				finalFocus={finalFocusRef}
			>
				<DrawerHeader>
					<DrawerTitle>{t('common:invite-member')}</DrawerTitle>
					<DrawerDescription>
						{t('invite-member-description')}
					</DrawerDescription>
				</DrawerHeader>
				<DrawerForm methods={methods} onSubmit={onSubmit}>
					<DrawerBody className="space-y-5">
						<Field.Email
							name="email"
							label={t('invite-email-label')}
							placeholder={t('common:email-placeholder')}
							helperText={t('invite-email-hint', { name: tenantName })}
						/>
						{canViewRoles ? (
							<InviteRolesField
								tenantId={tenantId}
								name="roles"
								label={t('common:roles')}
								isActorFullAccess={permissions.hasFullAccess}
							/>
						) : (
							<p
								data-testid="invite-roles-no-access"
								className="text-[13px] text-muted-foreground"
							>
								{t('invite-roles-no-access')}
							</p>
						)}
					</DrawerBody>
					<DrawerFooter>
						<Button
							type="button"
							variant="outline"
							onClick={guard.requestClose}
						>
							{t('common:cancel')}
						</Button>
						<Button type="submit" loading={invite.isPending}>
							<IconSend aria-hidden="true" className="size-4" />
							{t('common:send-invitation')}
						</Button>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
