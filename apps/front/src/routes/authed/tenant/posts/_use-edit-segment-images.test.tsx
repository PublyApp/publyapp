/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { DeferredImageSelection } from './_post-image-picker-cards';
import type { SegmentDraft } from './_segment-draft';
import type { AttachDeferredImagesOutcome } from './_use-attach-deferred-images';
import type { PostFormValues } from './_use-edit-segment-images';
import { useEditSegmentImages } from './_use-edit-segment-images';

const mocks = vi.hoisted(() => ({
	attachAll:
		vi.fn<
			(
				postId: string,
				images: DeferredImageSelection[],
				isCurrent: () => boolean,
			) => Promise<AttachDeferredImagesOutcome>
		>(),
}));

vi.mock('./_use-attach-deferred-images', () => ({
	useAttachDeferredImages: () => ({ attachAll: mocks.attachAll }),
}));
vi.mock('./_use-raise-session-end', () => ({
	useRaiseSessionEnd: () => () => false,
}));
vi.mock('~/lib/i18n/use-image-upload-failure-message', () => ({
	useImageUploadFailureMessage: () => () => 'upload failed',
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

const segments: SegmentDraft[] = [
	{ id: 'seg-a', text: '', serverId: 'stored-a' },
];

const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={new QueryClient()}>
		{children}
	</QueryClientProvider>
);

const picked: DeferredImageSelection[] = [
	{
		id: 'img-1',
		file: new File(['x'], 'a.png'),
		altText: '',
		segmentKey: 'seg-a',
	},
];

afterEach(() => {
	cleanup();
	mocks.attachAll.mockReset();
});

const mountWithUploadInFlight = async () => {
	let finish: (outcome: AttachDeferredImagesOutcome) => void = () => {};
	mocks.attachAll.mockReturnValue(
		new Promise((resolve) => {
			finish = resolve;
		}),
	);
	const hook = renderHook(
		({ postId }: { postId: string }) =>
			useEditSegmentImages({
				methods: useForm<PostFormValues>({
					defaultValues: { body: '', segments },
				}),
				postId,
				tenantId: 't1',
				hasStoredSegments: true,
				segments,
			}),
		{ wrapper, initialProps: { postId: 'post-1' } },
	);
	act(() => hook.result.current.onPick('seg-a', picked));
	await waitFor(() => expect(mocks.attachAll).toHaveBeenCalledTimes(1));
	const isCurrent = mocks.attachAll.mock.calls[0]?.[2];
	if (!isCurrent) {
		throw new Error('attachAll was not called with an isCurrent check');
	}
	return { ...hook, finish, isCurrent };
};

describe('useEditSegmentImages attempt scope', () => {
	test('ItShouldKeepTheUploadAttemptCurrentWhileTheSamePostShows', async () => {
		const { rerender, isCurrent } = await mountWithUploadInFlight();

		rerender({ postId: 'post-1' });

		expect(isCurrent()).toBe(true);
	});

	test('ItShouldSupersedeTheInFlightUploadWhenAnotherPostShows', async () => {
		const { rerender, result, finish, isCurrent } =
			await mountWithUploadInFlight();

		rerender({ postId: 'post-2' });

		expect(isCurrent()).toBe(false);
		await act(async () => {
			finish({ ok: true, assetIds: new Map() });
		});
		// The superseded attempt must not clear the files it no longer owns.
		expect(result.current.queued).toHaveLength(1);
	});
});
