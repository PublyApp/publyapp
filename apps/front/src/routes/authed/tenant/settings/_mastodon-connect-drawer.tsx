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
import {
	type FediverseProvider,
	useStartMastodonConnectMutation,
} from '~/lib/query/mastodon-connect';
import type { SocialAccountRow } from '~/lib/query/social-accounts';

import { resetOnClose } from './_reset-on-close';

/** The instance host of a stored Mastodon handle (`name@host`), for reconnect. */
const hostOf = (account: SocialAccountRow | undefined): string =>
	account?.displayHandle.split('@').pop() ?? '';

/** Per-network copy keys (explicit `settings:` prefix, see social-accounts.ts). */
const COPY = {
	mastodon: {
		connectTitle: 'settings:mastodon-connect-title',
		reconnectTitle: 'settings:mastodon-reconnect-title',
		label: 'settings:mastodon-instance-label',
		help: 'settings:mastodon-instance-help',
		submit: 'settings:mastodon-submit',
	},
	pixelfed: {
		connectTitle: 'settings:pixelfed-connect-title',
		reconnectTitle: 'settings:pixelfed-reconnect-title',
		label: 'settings:pixelfed-instance-label',
		help: 'settings:pixelfed-instance-help',
		submit: 'settings:pixelfed-submit',
	},
} satisfies Record<FediverseProvider, Record<string, string>>;

const getSchema = (help: string) =>
	z.object({
		instance: z.string().trim().min(3, { message: help }),
	});

type FormValues = z.infer<ReturnType<typeof getSchema>>;

/** Mastodon and Pixelfed share this drawer (#2175). Connect AND reconnect: the user names their instance, the
 * API returns the instance's authorize URL and the browser goes there; the
 * instance sends it back to the integrations page, which finishes the flow. */
export const MastodonConnectDrawer = ({
	open,
	onOpenChange,
	tenantId,
	account,
	provider = 'mastodon',
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	tenantId: string;
	account?: SocialAccountRow;
	provider?: FediverseProvider;
}) => {
	const { t } = useTranslation(['settings']);
	const translateResponseMessage = useResponseMessageTranslator();
	const copy = COPY[provider];
	const startMutation = useStartMastodonConnectMutation();
	// Schema + resolver are built per language and per provider, not per render.
	const resolver = useMemo(
		() => zodResolver(getSchema(t(copy.help))),
		[t, copy.help],
	);
	const methods = useForm<FormValues>({
		resolver,
		defaultValues: { instance: hostOf(account) },
	});

	const guard = useUnsavedChangesGuard({
		isOpen: open,
		isDirty: methods.formState.isDirty,
		onOpenChange: resetOnClose(methods.reset, onOpenChange),
	});

	const onSubmit = methods.handleSubmit(async (values) => {
		try {
			const authorizeUrl = await startMutation.mutateAsync({
				tenantId,
				instance: values.instance,
				provider,
				// A reconnect must come back as this very account (#2186).
				socialAccountId: account?.id,
			});
			// Leaving for the instance is not a loss: no « Leave site? » prompt.
			guard.setOpen(false);
			window.location.assign(authorizeUrl);
		} catch (error) {
			const failure = toLocalizedFailure(error);
			const instanceError = getFieldMessage(failure, 'instance');
			if (instanceError !== undefined) {
				methods.setError('instance', { message: instanceError });
				return;
			}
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
			<DrawerContent
				data-testid={`${provider}-${account ? 'reconnect' : 'connect'}-drawer`}
			>
				<DrawerHeader>
					<DrawerTitle>
						{t(account ? copy.reconnectTitle : copy.connectTitle)}
					</DrawerTitle>
				</DrawerHeader>
				<DrawerForm methods={methods} onSubmit={onSubmit}>
					<DrawerBody>
						<Field.Text
							name="instance"
							label={t(copy.label)}
							helperText={t(copy.help)}
							isDisabled={account !== undefined}
							data-testid="mastodon-instance"
						/>
						{methods.formState.errors.root?.message ? (
							<p role="alert" className="text-destructive text-sm">
								{methods.formState.errors.root.message}
							</p>
						) : null}
					</DrawerBody>
					<DrawerFooter>
						<Button type="submit" loading={startMutation.isPending}>
							{t(copy.submit)}
						</Button>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
