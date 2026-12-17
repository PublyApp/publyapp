import { zodResolver } from '@hookform/resolvers/zod';
import { IconSend } from '@tabler/icons-react';
import { useEffect, useState, type RefObject } from 'react';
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

type InviteMemberDrawerProps = {
	tenantId: string;
	tenantName: string;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	finalFocusRef?: RefObject<HTMLButtonElement | null>;
};

/** Right drawer (bottom sheet on mobile): one e-mail and the roles to grant.
 * Open state lives in the URL (`?invite=1`), owned by the page. Each opening
 * mounts a fresh form (an abandoned one never comes back, whichever way the
 * drawer was left) and a request still in flight belongs to its own opening. */
export const InviteMemberDrawer = (props: InviteMemberDrawerProps) => {
	const [sessionKey, setSessionKey] = useState(0);
	const [wasOpen, setWasOpen] = useState(props.isOpen);
	if (wasOpen !== props.isOpen) {
		setWasOpen(props.isOpen);
		if (props.isOpen) {
			setSessionKey((key) => key + 1);
		}
	}

	return <InviteMemberDrawerSession {...props} key={sessionKey} />;
};

/** « Is this instance still mounted », read when an async step ends. */
const useIsMountedGetter = () => {
	const [state] = useState({ isMounted: true });
	useEffect(() => {
		state.isMounted = true;

		return () => {
			state.isMounted = false;
		};
	}, [state]);

	return () => state.isMounted;
};

const InviteMemberDrawerSession = ({
	tenantId,
	tenantName,
	isOpen,
	onOpenChange,
	finalFocusRef,
}: InviteMemberDrawerProps) => {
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

	const isSending = methods.formState.isSubmitting;
	const isStillOpenedHere = useIsMountedGetter();
	const guard = useUnsavedChangesGuard({
		isOpen,
		isDirty: methods.formState.isDirty,
		onOpenChange,
	});
	// Nothing closes the drawer while the invitation is on its way.
	const requestClose = () => {
		if (!isSending) {
			guard.requestClose();
		}
	};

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
				setRolesError: (rolesError) =>
					methods.setError(canViewRoles ? 'roles' : 'email', rolesError),
				translateFieldError,
				translateResponseMessage,
				fallback: t('common:invite-tenant-user-failed'),
				messages: {
					staffAccount: t('invite-staff-account-refusal'),
					roleGone: t('invite-role-gone'),
					notAllowed: t('invite-role-forbidden'),
					tooManyRoles: (max) => t('invite-roles-limit', { max }),
				},
			});
			return;
		}
		// A later opening is not this one: it keeps its own form.
		if (isStillOpenedHere()) {
			guard.setOpen(false);
		}
	});

	return (
		<Drawer
			open={isOpen}
			onOpenChange={(next) => {
				if (next) {
					guard.setOpen(true);
					return;
				}
				requestClose();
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
						<Button type="button" variant="outline" onClick={requestClose}>
							{t('common:cancel')}
						</Button>
						<Button type="submit" loading={isSending}>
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
