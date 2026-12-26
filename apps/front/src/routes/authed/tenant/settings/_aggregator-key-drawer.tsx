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
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import {
	type AggregatorRow,
	useSaveAggregatorKeyMutation,
} from '~/lib/query/aggregators';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { resetOnClose } from './_reset-on-close';

const getSchema = (message: string) =>
	z.object({ apiKey: z.string().trim().min(8, { message }) });

type FormValues = z.infer<ReturnType<typeof getSchema>>;

/** Save or rotate an organisation's own aggregator key. Generic: the name and
 * help link come from the aggregator row. The key is a secret: it is a password
 * field, lives only in form state and is wiped on close; the page afterwards
 * shows the last 4 characters only. */
export const AggregatorKeyDrawer = ({
	aggregator,
	onOpenChange,
	tenantId,
}: {
	/** The aggregator whose key is being set; `null` keeps the drawer closed. */
	aggregator: AggregatorRow | null;
	onOpenChange: (open: boolean) => void;
	tenantId: string;
}) => {
	const { t } = useTranslation(['settings']);
	const translateResponseMessage = useResponseMessageTranslator();
	const saveMutation = useSaveAggregatorKeyMutation();
	const name = aggregator?.displayName ?? '';
	const resolver = useMemo(
		() => zodResolver(getSchema(t('aggregator-key-too-short'))),
		[t],
	);
	const methods = useForm<FormValues>({
		resolver,
		defaultValues: { apiKey: '' },
	});

	const guard = useUnsavedChangesGuard({
		isOpen: aggregator !== null,
		isDirty: methods.formState.isDirty,
		onOpenChange: resetOnClose(methods.reset, onOpenChange),
	});

	const onSubmit = methods.handleSubmit(async (values) => {
		if (aggregator === null) {
			return;
		}
		try {
			await saveMutation.mutateAsync({
				tenantId,
				kind: aggregator.kind,
				apiKey: values.apiKey,
			});
			methods.reset();
			guard.setOpen(false);
		} catch (error) {
			const failure = toApiFailure(error);
			// The localised message of the problem's translationKey, never the raw
			// server sentence; a refused key belongs on the key field.
			const message = getLocalizedFailureMessage(failure, {
				translate: translateResponseMessage,
				fallback: t('common:an-error-occurred'),
			});
			const isKeyRefusal =
				failure.kind === 'validation' &&
				failure.fieldErrors['apiKey'] !== undefined;
			methods.setError(isKeyRefusal ? 'apiKey' : 'root', { message });
		}
	});

	return (
		<Drawer
			open={aggregator !== null}
			onOpenChange={(next) =>
				next ? guard.setOpen(true) : guard.requestClose()
			}
		>
			<DrawerContent data-testid="aggregator-key-drawer">
				<DrawerHeader>
					<DrawerTitle>{t('aggregator-drawer-title', { name })}</DrawerTitle>
				</DrawerHeader>
				<DrawerForm methods={methods} onSubmit={onSubmit}>
					<DrawerBody>
						<Field.Text
							name="apiKey"
							type="password"
							label={t('aggregator-key-label', { name })}
							helperText={t('aggregator-key-help', { name })}
							data-testid="aggregator-api-key"
						/>
						{aggregator?.keyHelpUrl ? (
							<a
								href={aggregator.keyHelpUrl}
								target="_blank"
								rel="noreferrer"
								className="text-primary text-sm underline"
							>
								{t('aggregator-key-get', { name })}
							</a>
						) : null}
						{methods.formState.errors.root?.message ? (
							<p role="alert" className="text-destructive text-sm">
								{methods.formState.errors.root.message}
							</p>
						) : null}
					</DrawerBody>
					<DrawerFooter>
						<Button type="submit" loading={saveMutation.isPending}>
							{t('aggregator-key-submit')}
						</Button>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
