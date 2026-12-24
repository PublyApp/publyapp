import { zodResolver } from '@hookform/resolvers/zod';
import { IconSend } from '@tabler/icons-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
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
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import {
	TENANT_PERMISSION,
	type PermissionKey,
} from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import { useTenantInviteMutation } from '~/lib/query/tenant-members';

import { focusEmailUnlessTouch } from './_focus-email-unless-touch';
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

/** Right drawer (a right panel on phones too): one e-mail and the roles to grant.
 * Open state lives in the URL (`?invite=1`). Each opening mounts a fresh form. */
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

/** « Still open here », read when an async step ends (not closed by Back). */
const useIsStillOpen = (isOpen: boolean) => {
	const isStillOpen = useRef(isOpen);
	useEffect(() => {
		isStillOpen.current = isOpen;

		return () => {
			isStillOpen.current = false;
		};
	}, [isOpen]);

	return () => isStillOpen.current;
};

/** A refusal goes on its field; a form closed meanwhile (Back, « Leave page »)
 * has none left, so it is a toast. */
const placeError =
	(methods: UseFormReturn<InviteFormValues>, isStillOpen: () => boolean) =>
	(field: 'email' | 'roles') =>
	(fieldError: { message: string }) =>
		isStillOpen()
			? methods.setError(field, fieldError)
			: toastLocalMutationResult.error(fieldError.message);

/** Only a member who may remove a member or cancel an invitation can free a place. */
const seatLimitAdviceKey = (can: (key: PermissionKey) => boolean) => {
	if (
		can(TENANT_PERMISSION.membersRemove) ||
		can(TENANT_PERMISSION.invitationsRevoke)
	) {
		return 'invite-seat-limit-next';
	}

	return 'invite-seat-limit-contact';
};

/** A roles refusal goes on the roles field, or on the e-mail field when the roles are not shown. */
const rolesRefusalField = (canViewRoles: boolean) => {
	if (canViewRoles) {
		return 'roles';
	}

	return 'email';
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
	const isStillOpen = useIsStillOpen(isOpen);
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
			const place = placeError(methods, isStillOpen);
			await showInviteFailure(error, {
				setEmailError: place('email'),
				setRolesError: place(rolesRefusalField(canViewRoles)),
				translateFieldError,
				translateResponseMessage,
				fallback: t('common:invite-tenant-user-failed'),
				messages: {
					staffAccount: t('invite-staff-account-refusal'),
					roleGone: t('invite-role-gone'),
					notAllowed: t('invite-role-forbidden'),
					seatLimitNext: t(seatLimitAdviceKey(permissions.can)),
				},
			});
			return;
		}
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
				data-testid="invite-member-drawer"
				finalFocus={finalFocusRef}
				initialFocus={focusEmailUnlessTouch}
			>
				<DrawerHeader>
					<DrawerTitle>{t('common:invite-member')}</DrawerTitle>
					<DrawerDescription>
						{t('invite-member-description')}
					</DrawerDescription>
				</DrawerHeader>
				<DrawerForm methods={methods} onSubmit={onSubmit}>
					<DrawerBody className="space-y-4">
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
