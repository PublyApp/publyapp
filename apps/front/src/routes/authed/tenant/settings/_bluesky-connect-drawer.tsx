import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Field } from '~/components/field';
import { Button } from '~/components/ui/button';
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerFooter,
	DrawerForm,
	DrawerHeader,
	DrawerTitle,
} from '~/components/ui/drawer';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
import { useUnsavedChangesGuard } from '~/lib/forms/use-unsaved-changes-guard';
import {
	getFieldMessage,
	getLocalizedFailureMessage,
	toLocalizedFailure,
} from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import type { SocialAccountRow } from '~/lib/query/social-accounts';
import {
	useConnectSocialAccountMutation,
	useReconnectSocialAccountMutation,
} from '~/lib/query/social-accounts';

import { AttachProjectsField } from './_attach-projects-field';
import { resetOnClose } from './_reset-on-close';

const APP_PASSWORD_HELP_URL = 'https://bsky.app/settings/app-passwords';

export type DrawerMode = 'connect' | 'reconnect';

const getSchema = (t: (k: string) => string, mode: DrawerMode) =>
	z.object({
		identifier:
			mode === 'reconnect'
				? z.string()
				: z
						.string()
						.trim()
						.min(3, { message: t('drawer-identifier-help') }),
		appPassword: z.string().min(1, { message: t('drawer-app-password-help') }),
		projectIds: z.array(z.string()),
	});

type FormValues = z.infer<ReturnType<typeof getSchema>>;

/** Connect AND reconnect share this drawer (spec §3): reconnect prefills the
 * handle, keeps the identifier read-only (C2 resolves by stored DID), and
 * hides the attachments step. Provider failures are surfaced AS-IS through
 * their settings-namespace keys; nothing generic. The app-password string
 * lives ONLY in RHF state and the form resets on close. */
export const BlueskyConnectDrawer = ({
	mode,
	open,
	onOpenChange,
	tenantId,
	account,
}: {
	mode: DrawerMode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	tenantId: string;
	account?: SocialAccountRow;
}) => {
	const { t } = useTranslation(['settings']);
	const translateResponseMessage = useResponseMessageTranslator();
	const connectMutation = useConnectSocialAccountMutation();
	const reconnectMutation = useReconnectSocialAccountMutation();
	// Schema + resolver are built per language and per mode, not per render.
	const resolver = useMemo(() => zodResolver(getSchema(t, mode)), [t, mode]);
	const methods = useForm<FormValues>({
		resolver,
		defaultValues: {
			identifier: account?.displayHandle ?? '',
			appPassword: '',
			projectIds: [],
		},
	});

	const guard = useUnsavedChangesGuard({
		isOpen: open,
		isDirty: methods.formState.isDirty,
		onOpenChange: resetOnClose(methods.reset, onOpenChange),
	});

	const onSubmit = methods.handleSubmit(async (values) => {
		try {
			if (mode === 'reconnect' && account) {
				await reconnectMutation.mutateAsync({
					tenantId,
					socialAccountId: account.id,
					appPassword: values.appPassword,
				});
			} else {
				await connectMutation.mutateAsync({
					tenantId,
					identifier: values.identifier,
					appPassword: values.appPassword,
				});
			}
			methods.reset();
			guard.setOpen(false);
		} catch (error) {
			const failure = toLocalizedFailure(error);

			// Field errors first: C2 keys the refused-credentials 422 on
			// `appPassword` — map it onto the field so the message sits next to
			// the input it invalidates.
			const appPasswordError = getFieldMessage(failure, 'appPassword');
			if (appPasswordError !== undefined) {
				methods.setError('appPassword', { message: appPasswordError });
				return;
			}

			// Everything else: root error resolved through getLocalizedFailureMessage —
			// the server's sanitised detail/title wins (transparent-cause rule);
			// only unknown shapes get the generic fallback.
			methods.setError('root', {
				message: getLocalizedFailureMessage(failure, {
					translate: translateResponseMessage,
					fallback: t('common:an-error-occurred'),
				}),
			});
		}
	});

	return (
		<Drawer
			open={open}
			onOpenChange={(next) =>
				next ? guard.setOpen(true) : guard.requestClose()
			}
		>
			<DrawerContent data-testid={`bluesky-${mode}-drawer`}>
				<DrawerHeader>
					<DrawerTitle>
						{t(
							mode === 'connect'
								? 'drawer-connect-title'
								: 'drawer-reconnect-title',
						)}
					</DrawerTitle>
				</DrawerHeader>
				<DrawerForm methods={methods} onSubmit={onSubmit}>
					<DrawerBody>
						<Field.Text
							name="identifier"
							label={t('drawer-identifier-label')}
							isDisabled={mode === 'reconnect'}
							data-testid="bluesky-identifier"
						/>
						<Field.Text
							name="appPassword"
							type="password"
							label={t('drawer-app-password-label')}
							helperText={t('drawer-app-password-help')}
							data-testid="bluesky-app-password"
						/>
						<a href={APP_PASSWORD_HELP_URL} target="_blank" rel="noreferrer">
							{t('drawer-app-password-help-link')}
						</a>
						{methods.formState.errors.root?.message ? (
							<p role="alert" className="text-destructive text-sm">
								{methods.formState.errors.root.message}
							</p>
						) : null}
						{mode === 'connect' ? (
							<AttachProjectsField name="projectIds" tenantId={tenantId} />
						) : null}
					</DrawerBody>
					<DrawerFooter>
						<Button type="submit">
							{t(
								mode === 'connect'
									? 'drawer-submit-connect'
									: 'drawer-submit-reconnect',
							)}
						</Button>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
