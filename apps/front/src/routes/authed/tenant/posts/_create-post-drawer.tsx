import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
	Drawer,
	DrawerContent,
	DrawerHeader,
	DrawerTitle,
	DrawerBody,
	DrawerFooter,
	DrawerForm,
} from '~/components/ui/drawer';
import { UnsavedChangesDialogs } from '~/components/ui/unsaved-changes-dialogs';
import { useLanguageKeyedZodResolver } from '~/lib/hooks/use-language-keyed-zod-resolver';
import {
	getLocalizedFailureMessage,
	toLocalizedFailure,
} from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import { invalidateTenantPosts } from '~/lib/query/tenant-posts';
import { useTenantProjectsQuery } from '~/lib/query/tenant-projects';

import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import { AttemptCancelledError, AttemptTimedOutError } from './_attempt';
import { CreatePostFields } from './_create-post-drawer-body';
import { CreatePostActions } from './_create-post-drawer-parts';
import {
	countBySegment,
	imageSizesOf,
	imagesOfLiveSegments,
	postImages,
} from './_deferred-images';
import { toastLateFailure } from './_late-failure';
import { PublishOnBlock } from './_publish-on-block';
import {
	NO_SEGMENTS,
	segmentNumberOf,
	segmentsShifted,
} from './_segment-draft';
import { useCreatePostLeaveGuard } from './_use-create-post-leave-guard';
import { useDestinationOverrides } from './_use-destination-overrides';
import { useImageHandoff } from './_use-image-handoff';
import { usePreparePublish } from './_use-prepare-publish';
import { usePublishSelection } from './_use-publish-selection';
import { useRaiseSessionEnd } from './_use-raise-session-end';

const getSchema = (t: (k: string) => string) =>
	z.object({
		body: z
			.string()
			.trim()
			.min(1, { message: t('posts:body-required') })
			.max(20000, { message: t('posts:body-too-long') }),
		projectId: z.string().nullable().optional(),
		// Thread follow-ups (segments 2..N); at most 24 after the first body.
		segments: z
			.array(
				z.object({
					id: z.string(),
					text: z.string().max(20000, { message: t('posts:segment-too-long') }),
				}),
			)
			.max(24),
	});

type FormValues = z.infer<ReturnType<typeof getSchema>>;

/** What the form holds when the drawer opens, and again after every close. */
const EMPTY_POST: FormValues = { body: '', projectId: null, segments: [] };

/** The text, project and follow-ups of the form, as the server would keep them. */
const snapshotOf = (values: FormValues): string =>
	JSON.stringify([
		values.body.trim(),
		values.projectId ?? null,
		values.segments.map((segment) => segment.text),
	]);

/** A refused field shows on its own input; the rest shows once, above the form. */
const placeCreateFailure = (
	failure: ApiFailure,
	{
		rootMessage,
		setFieldError,
		setRootError,
	}: {
		rootMessage: (failure: ApiFailure) => string;
		setFieldError: (field: string, message: string | undefined) => void;
		setRootError: (message: string) => void;
	},
): void => {
	const fieldErrors =
		failure.kind === 'validation' ? failure.fieldErrors : undefined;
	for (const [field, messages] of Object.entries(fieldErrors ?? {})) {
		setFieldError(field, messages[0]);
	}

	if (!fieldErrors?.body && !fieldErrors?.projectId) {
		setRootError(rootMessage(failure));
	}
};

/** Whether the attempt's error needs no message of its own: it was cancelled, it
 * timed out (said by `onTimedOut`), or the session ended (the central logout). */
const isHandledAttemptError = (
	error: unknown,
	{
		onTimedOut,
		raiseSessionEnd,
	}: { onTimedOut: () => void; raiseSessionEnd: (error: unknown) => boolean },
): boolean => {
	if (error instanceof AttemptCancelledError) {
		return true;
	}
	if (error instanceof AttemptTimedOutError) {
		onTimedOut();
		return true;
	}
	return raiseSessionEnd(error);
};

/** One Publish / Schedule click's preparation, as an attempt: the post it
 * hands back, or null when the request must not go out (superseded, refused,
 * timed out, session ended). */
const prepareAttempt = async ({
	handoff,
	publishPrep,
	setPreparing,
	onTimedOut,
	raiseSessionEnd,
}: {
	handoff: ReturnType<typeof useImageHandoff>;
	publishPrep: ReturnType<typeof usePreparePublish>;
	setPreparing: (isPreparing: boolean) => void;
	onTimedOut: () => void;
	raiseSessionEnd: (error: unknown) => boolean;
}) => {
	const attempt = handoff.beginAttempt();
	setPreparing(true);
	return publishPrep
		.prepare(attempt)
		.then(
			// Immediately before the request goes out.
			(value) => (attempt.isCurrent() ? value : null),
			(error: unknown) => {
				if (error instanceof AttemptTimedOutError) {
					onTimedOut();
				} else if (!(error instanceof AttemptCancelledError)) {
					// An ended session goes to the central logout, not to a message.
					if (raiseSessionEnd(error)) {
						return null;
					}
					throw error;
				}
				return null;
			},
		)
		.finally(() => setPreparing(false));
};

export const CreatePostDrawer = ({
	open,
	onOpenChange,
	tenantId,
}: {
	open: boolean;
	onOpenChange: (o: boolean) => void;
	tenantId: string;
}) => {
	const { t } = useTranslation(['posts', 'common']);
	const translateResponseMessage = useResponseMessageTranslator();
	const qc = useQueryClient();
	const raiseSessionEnd = useRaiseSessionEnd();
	const projectsQuery = useTenantProjectsQuery({ tenantId });
	// Language-keyed resolver: schema + resolver built once per language, not
	// once per render.
	const resolver = useLanguageKeyedZodResolver<FormValues>(getSchema, [
		'posts',
		'common',
	]);
	const methods = useForm<FormValues>({
		resolver,
		defaultValues: EMPTY_POST,
	});
	// useWatch, not a render-time `methods.watch()` (which makes React Hook Form
	// incompatible with the React compiler).
	const body = useWatch({ control: methods.control, name: 'body' }) ?? '';
	const projectId =
		useWatch({ control: methods.control, name: 'projectId' }) ?? null;
	const selection = usePublishSelection(projectId);
	const segments =
		useWatch({ control: methods.control, name: 'segments' }) ?? NO_SEGMENTS;
	const destinationOverrides = useDestinationOverrides(
		segments.map((segment) => segment.id),
	);

	const handoff = useImageHandoff(tenantId);
	const { deferredImages, setDeferredImages } = handoff;

	const publishPrep = usePreparePublish({
		methods,
		tenantId,
		deferredImages,
		setDeferredImages,
		tryAttach: handoff.tryAttach,
		onProjectDropped: selection.clear,
	});

	// The ONE way out of the drawer (Cancel, Escape, Discard, a finished save):
	// no handoff, publish intent, selection or retry in flight survives it.
	const resetAll = () => {
		handoff.reset();
		publishPrep.forget();
		destinationOverrides.resetAll();
	};

	// Each Publish / Schedule click is an attempt: Cancel/close, unmount, a Save
	// or a newer click supersede it, and nothing of it is sent afterwards. Its
	// waits are bounded, so a stalled request ends in a visible error. Cancel is
	// never blocked.
	const [preparing, setPreparing] = useState(false);
	// A publish or schedule from the click to the answer (the block reports it).
	const [isSending, setIsSending] = useState(false);
	const prepareForPublish = () =>
		prepareAttempt({
			handoff,
			publishPrep,
			setPreparing,
			onTimedOut: () =>
				methods.setError('root', { message: t('posts:attempt-timed-out') }),
			raiseSessionEnd,
		});
	// While something is in flight Publish, Schedule, Save, Try again and
	// Discard wait (a second click would repeat the draft save or the uploads).
	const busy =
		handoff.isPending ||
		preparing ||
		isSending ||
		methods.formState.isSubmitting;

	// Cancel, the cross, Escape, a click outside, a link or Back ask first when
	// something would be lost; a close while a request is in flight keeps the text.
	const { guard, setHasScheduleEntry } = useCreatePostLeaveGuard({
		isOpen: open,
		onOpenChange,
		isBusy: busy,
		isFormDirty: methods.formState.isDirty,
		deferredImages,
		selection,
		destinationOverrides,
		hasImageEdits: publishPrep.hasImageEdits,
		onDrop: () => {
			// A save or publish already on the wire may still create a draft: refresh
			// the list so it does not appear out of nowhere later.
			if (busy || publishPrep.createdPostId !== null) {
				void invalidateTenantPosts(qc, tenantId);
			}
			resetAll();
			setSavedSnapshot(null);
			methods.reset(EMPTY_POST);
		},
	});

	const completeAndClose = async () => {
		resetAll();
		await invalidateTenantPosts(qc, tenantId);
		guard.setOpen(false);
	};

	const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);

	// The draft is saved and the person is leaving the panel: a text edited
	// since is not, so it is asked about first.
	const leaveSavedDraft = (leave: () => void | Promise<void>) =>
		snapshotOf({ body, projectId, segments }) === savedSnapshot
			? leave()
			: guard.dialogs.onDiscardOpenChange(true);

	const onSubmit = methods.handleSubmit(async (values) => {
		try {
			if (!tenantId) {
				// Unreachable behind the workspace shell (an unresolved tenant
				// redirects to the picker), but a missing scope must surface as
				// the neutral fallback, never as a leaked internal error string.
				methods.setError('root', {
					message: t('common:an-error-occurred'),
				});
				return;
			}

			// A save is an attempt too: it supersedes any publish attempt and drops
			// the intent an earlier click left behind.
			const attempt = handoff.beginAttempt();
			// A publish that failed earlier already created the post: save onto it.
			const created = await attempt.run(
				publishPrep.saveDraft(values, attempt),
				toastLateFailure('posts:post-not-saved-after-leaving'),
			);
			if (!attempt.isCurrent()) {
				return;
			}
			setSavedSnapshot(snapshotOf(values));

			// The picker collects a deferred image selection while the post
			// does not exist yet; it is attached right after creation.
			const attached = await publishPrep.syncImages(created.id, attempt);
			if (attached === null) {
				// The post was created and stays consistent (it keeps the
				// images that did attach); the drawer stays open on the
				// handoff surface naming the cause with the retry/discard
				// actions.
				return;
			}

			if (!attempt.isCurrent()) {
				return;
			}
			await completeAndClose();
		} catch (error) {
			if (
				isHandledAttemptError(error, {
					onTimedOut: () =>
						methods.setError('root', { message: t('posts:attempt-timed-out') }),
					raiseSessionEnd,
				})
			) {
				return;
			}
			placeCreateFailure(toLocalizedFailure(error), {
				setFieldError: (field, message) =>
					methods.setError(field as keyof FormValues, { message }),
				setRootError: (message) => methods.setError('root', { message }),
				rootMessage: (failure) =>
					getLocalizedFailureMessage(failure, {
						fallback: t('common:an-error-occurred'),
						translate: translateResponseMessage,
					}),
			});
		}
	});

	const handleDiscardImage = () =>
		leaveSavedDraft(() => {
			// The created post is kept: it is consistent without the remaining
			// images; only the failed attachment attempt is dropped.
			guard.setOpen(false);
		});

	return (
		<Drawer
			open={open}
			onOpenChange={(next) =>
				next ? guard.setOpen(true) : guard.requestClose()
			}
		>
			<DrawerContent width={736} data-testid="tenant-posts-create-drawer">
				<DrawerHeader>
					<DrawerTitle>{t('posts:new-post')}</DrawerTitle>
				</DrawerHeader>
				<DrawerForm methods={methods} onSubmit={onSubmit}>
					<DrawerBody>
						<CreatePostFields
							body={body}
							segments={segments}
							segmentErrors={segments.map(
								(_, index) =>
									methods.formState.errors.segments?.[index]?.text?.message,
							)}
							onSegmentsChange={(next) => {
								if (segmentsShifted(segments, next)) {
									methods.clearErrors('segments');
								}
								methods.setValue('segments', next, { shouldDirty: true });
							}}
							rootError={methods.formState.errors.root?.message}
							projectsQuery={projectsQuery}
							selection={selection}
							destinationOverrides={destinationOverrides}
							deferredImages={deferredImages}
							onSelectImages={publishPrep.selectImages}
							isBusy={busy}
							handoff={
								handoff.postId === null
									? null
									: {
											cause: handoff.cause,
											segmentNumber: segmentNumberOf(
												handoff.failedSegmentKey,
												segments,
											),
											busy,
											onRetry: () =>
												void handoff.retryAttach(
													async () => leaveSavedDraft(completeAndClose),
													publishPrep.refreshSegmentIds,
												),
											onDiscard: handleDiscardImage,
										}
							}
						/>
					</DrawerBody>
					<DrawerFooter>
						<div className="w-full space-y-3">
							<PublishOnBlock
								selection={selection}
								destinationOverrides={destinationOverrides}
								body={body}
								segments={segments}
								imageKeys={postImages(deferredImages).map((image) => image.id)}
								segmentImageCounts={countBySegment(
									imagesOfLiveSegments(
										deferredImages,
										segments.map((segment) => segment.id),
									),
								)}
								imageSizes={imageSizesOf(
									imagesOfLiveSegments(
										deferredImages,
										segments.map((segment) => segment.id),
									),
								)}
								onBeforePublish={prepareForPublish}
								onScheduleEntryChange={setHasScheduleEntry}
								onSendingChange={setIsSending}
								disabled={busy}
								onPublishInterrupted={handoff.keepIntent}
							/>
							<CreatePostActions
								isSubmitting={busy}
								onCancel={guard.requestClose}
							/>
						</div>
					</DrawerFooter>
				</DrawerForm>
			</DrawerContent>
			<UnsavedChangesDialogs {...guard.dialogs} />
		</Drawer>
	);
};
