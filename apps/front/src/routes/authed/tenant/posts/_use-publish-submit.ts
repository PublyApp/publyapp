import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsStillOpen } from '~/lib/forms/use-is-still-open';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import { toWireDestinations } from '~/lib/publishing/destination-overrides';
import type {
	DestinationOverrides,
	WireDestination,
} from '~/lib/publishing/destination-overrides';
import { invalidateTenantPosts } from '~/lib/query/tenant-posts';
import {
	invalidateTenantPublications,
	tenantPublicationsApi,
} from '~/lib/query/tenant-publications';
import { invalidateTenantScheduledPublications } from '~/lib/query/tenant-scheduled-publications';
import { useResolvedWorkspaceTenantId } from '~/lib/query/tenants-for-picker';
import { getBrowserTimeZone } from '~/utils/format-time';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { AttemptCancelledError, AttemptTimedOutError } from './_attempt';
import type { Attempt } from './_attempt';
import { toastLate, toastLateFailure } from './_late-failure';
import { useRaiseSessionEnd } from './_use-raise-session-end';

/** A post that exists and is ready to be published. */
export type PreparedPost = {
	postId: string;
	/** Asset id by local image key, for images uploaded just before the
	 * publish (the creation drawer). A key it does not list is already an
	 * asset id. */
	assetIdByKey?: ReadonlyMap<string, string>;
	/** The attempt that prepared the post (creation drawer): the request is
	 * not sent once it was superseded, and its wait is bounded. */
	attempt?: Attempt;
};

type PendingKind = 'publish' | 'schedule';

type SendArgs = {
	tenantId: string;
	postId: string;
	destinations: WireDestination[];
};
/** Says whether the server made any publication: a 200 with none must not look sent. */
type Send = (args: SendArgs) => Promise<boolean>;

const LATE_FAILURE_KEY = {
	publish: 'posts:post-not-published-after-leaving',
	schedule: 'posts:post-not-scheduled-after-leaving',
} as const;

/** A 200 that made no publication, heard after the person left, reads as not sent. */
const lateNothingMade = (kind: PendingKind) => (wasMade: boolean) => {
	if (!wasMade) {
		toastLate(LATE_FAILURE_KEY[kind]);
	}
};

const MADE_NOTHING_KEY = 'posts:schedule-nothing-scheduled';

const listsNoPublication = (result: unknown): boolean =>
	typeof result === 'object' &&
	result !== null &&
	'publications' in result &&
	Array.isArray(result.publications) &&
	result.publications.length === 0;

type SubmitArgs = {
	/** Present once the post exists (edit page). */
	postId: string | null | undefined;
	/** In the creation drawer: saves the draft (and uploads its images) first
	 * and hands back the created post; null aborts the submit. */
	onBeforePublish: (() => Promise<PreparedPost | null>) | undefined;
	selectedIds: readonly string[];
	overrides: DestinationOverrides;
	segmentKeys: readonly string[];
	/** The post's images (keys): an override naming a removed one is not sent. */
	imageKeys: readonly string[];
	/** Called when `onBeforePublish` stopped the submit (null, whatever the
	 * reason: the caller knows it): hands back a function that redoes the same
	 * KIND of request once what stopped it (images that did not attach) is
	 * fixed (#2179). It runs with the state of the render it is called in, so it
	 * sends to the destinations selected THEN, and a schedule keeps the instant
	 * that was picked at the original click (a time that has since passed is
	 * refused by the server like any past schedule). */
	onInterrupted?: (resume: () => void) => void;
	/** Tells the caller when a publish or schedule starts and when it is over
	 * (the whole of it: the draft, the images, the request). */
	onSendingChange?: (isSending: boolean) => void;
};

/** Publish now / Schedule for the composer: both send `destinations[]` (one
 * item per selected account, `overrides` only on customized ones), refresh the
 * publication lists, then land on History (now) or the Queue (scheduled).
 * Failures stay inline through `getLocalizedFailureMessage(toApiFailure(error))`. */
export const usePublishSubmit = ({
	postId,
	onBeforePublish,
	selectedIds,
	overrides,
	segmentKeys,
	imageKeys,
	onInterrupted,
	onSendingChange,
}: SubmitArgs) => {
	const { t } = useTranslation(['common', 'posts']);
	const translateResponseMessage = useResponseMessageTranslator();
	const navigate = useNavigate();
	const isStillHere = useIsStillOpen(true);
	const raiseSessionEnd = useRaiseSessionEnd();
	const queryClient = useQueryClient();
	const tenantId = useResolvedWorkspaceTenantId();
	const [pending, setPending] = useState<PendingKind | null>(null);
	const [failureMessage, setFailureMessage] = useState<string | null>(null);

	/** The post to send, or null when there is none (the caller of
	 * `onBeforePublish` has already said why). */
	const prepare = async (): Promise<PreparedPost | null> => {
		if (onBeforePublish) {
			return onBeforePublish();
		}
		return postId ? { postId } : null;
	};

	const latestSubmit = useRef<
		((kind: PendingKind, send: Send) => Promise<void>) | null
	>(null);

	/** The request went out: unsaved customizations no longer matter, and the
	 * leave guard must not offer "stay" (a second click would publish twice).
	 * A person who left the page meanwhile is not sent anywhere. */
	const handleSent = (kind: PendingKind) => {
		if (!isStillHere()) {
			return;
		}
		void navigate({
			to: kind === 'publish' ? '/tenant/posts/history' : '/tenant/posts/queue',
			ignoreBlocker: true,
		});
	};

	const handleSubmit = (kind: PendingKind, send: Send) => {
		onSendingChange?.(true);
		return runSubmit(kind, send).finally(() => onSendingChange?.(false));
	};

	const runSubmit = async (kind: PendingKind, send: Send) => {
		if (!tenantId) {
			return;
		}

		setPending(kind);
		setFailureMessage(null);

		try {
			const prepared = await prepare();
			if (prepared === null) {
				setPending(null);
				// Resumed through the ref so it runs with the state of the render
				// after the fix, not the one captured at this click.
				onInterrupted?.(() => void latestSubmit.current?.(kind, send));
				return;
			}
			// Superseded (Cancel, unmount, another click) since the draft was
			// prepared: the user no longer wants this request.
			if (prepared.attempt && !prepared.attempt.isCurrent()) {
				setPending(null);
				return;
			}
			const sending = send({
				tenantId,
				postId: prepared.postId,
				destinations: toWireDestinations({
					accountIds: selectedIds,
					overrides,
					segmentKeys,
					imageKeys,
					assetIdByKey: prepared.assetIdByKey,
				}),
			});
			const made = await (prepared.attempt
				? prepared.attempt.run(
						sending,
						toastLateFailure(LATE_FAILURE_KEY[kind]),
						lateNothingMade(kind),
					)
				: sending);
			// The post's status follows its publications: the lists refresh in the
			// background, so a close and a reopen never wait for them.
			void invalidateTenantPosts(queryClient, tenantId);
			void invalidateTenantPublications(queryClient, tenantId);
			void invalidateTenantScheduledPublications(queryClient, tenantId);
			// Cancelled or left meanwhile: the request is done, but the user is
			// somewhere else now, so nothing is navigated for them.
			if (prepared.attempt && !prepared.attempt.isCurrent()) {
				setPending(null);
				return;
			}
			if (!made) {
				setPending(null);
				setFailureMessage(t(MADE_NOTHING_KEY));
				return;
			}
		} catch (error) {
			setPending(null);
			if (error instanceof AttemptCancelledError) {
				// Cancelled while waiting: no message, no navigation. The request
				// may still have landed, so the lists refresh to show it.
				void invalidateTenantPosts(queryClient, tenantId);
				void invalidateTenantPublications(queryClient, tenantId);
				void invalidateTenantScheduledPublications(queryClient, tenantId);
				return;
			}
			if (error instanceof AttemptTimedOutError) {
				setFailureMessage(t('posts:attempt-timed-out'));
				return;
			}
			// An ended session goes to the central logout, not to a message.
			if (raiseSessionEnd(error)) {
				return;
			}
			setFailureMessage(
				getLocalizedFailureMessage(toApiFailure(error), {
					fallback: t('common:an-error-occurred'),
					translate: translateResponseMessage,
				}),
			);
			return;
		}

		setPending(null);
		handleSent(kind);
	};

	useEffect(() => {
		latestSubmit.current = handleSubmit;
	});

	return {
		pending,
		failureMessage,
		publishNow: () =>
			handleSubmit('publish', async (args) => {
				await tenantPublicationsApi.publishNow.mutationFn(args);
				// The answer lists no publication: nothing to check here.
				return true;
			}),
		schedule: (at: Date) =>
			handleSubmit('schedule', async (args) => {
				const result = await tenantPublicationsApi.schedule.mutationFn({
					...args,
					scheduledAt: at.toISOString(),
					timeZone: getBrowserTimeZone(),
				});
				return !listsNoPublication(result);
			}),
	};
};
