/**
 * @vitest-environment jsdom
 */
// A request answered after the person left the page must not navigate them
// anywhere: the move to the bin and the publish of the edit page.
import { act, cleanup, renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	remove: vi.fn<(input: Record<string, unknown>) => Promise<void>>(),
	publishNow: vi.fn<(input: Record<string, unknown>) => Promise<void>>(),
}));

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('@tanstack/react-router', () => ({
	useNavigate: () => mocks.navigate,
	useRouter: () => ({ navigate: mocks.navigate }),
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('~/lib/i18n/use-response-message-translator', () => ({
	useResponseMessageTranslator: () => (message: string) => message,
}));
vi.mock('~/lib/query/tenant-posts', () => ({
	invalidateTenantPosts: vi
		.fn<(qc: unknown, tenantId: string) => Promise<void>>()
		.mockResolvedValue(undefined),
	savePost: vi.fn<() => Promise<void>>(),
	useDeleteTenantPostMutation: () => ({ mutateAsync: mocks.remove }),
}));
vi.mock('~/lib/query/tenant-publications', () => ({
	invalidateTenantPublications: vi
		.fn<(qc: unknown, tenantId: string) => Promise<void>>()
		.mockResolvedValue(undefined),
	tenantPublicationsApi: { publishNow: { mutationFn: mocks.publishNow } },
}));
vi.mock('~/lib/query/tenant-scheduled-publications', () => ({
	invalidateTenantScheduledPublications: vi
		.fn<(qc: unknown, tenantId: string) => Promise<void>>()
		.mockResolvedValue(undefined),
}));
vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => 't-1',
}));
vi.mock('~/lib/publishing/destination-overrides', () => ({
	toWireDestinations: () => [],
}));

import { useEditPostActions } from './_use-edit-post-actions';
import type { PostFormValues } from './_use-edit-segment-images';
import { usePublishSubmit } from './_use-publish-submit';

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

/** A request that answers when told to. */
const slowRequest = (
	request: typeof mocks.remove | typeof mocks.publishNow,
) => {
	let answer: () => void = () => undefined;
	request.mockReturnValue(
		new Promise<void>((resolve) => {
			answer = resolve;
		}),
	);
	return () => answer();
};
const flush = async () => {
	for (let i = 0; i < 6; i += 1) {
		await act(async () => Promise.resolve());
	}
};

describe('a late answer after leaving the page', () => {
	test('ItShouldNotNavigateAfterAMoveToTheBinAnsweredLate', async () => {
		const answer = slowRequest(mocks.remove);
		const { result, unmount } = renderHook(() => {
			const methods = useForm<PostFormValues>();
			return useEditPostActions({
				methods,
				postId: 'p-1',
				tenantId: 't-1',
				hasStoredSegments: false,
				canGoBack: false,
				onProjectDropped: () => undefined,
			});
		});
		act(() => result.current.setPendingBinId('p-1'));

		void result.current.confirmBin();
		await flush();
		unmount();
		answer();
		await flush();

		expect(mocks.remove).toHaveBeenCalledTimes(1);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('ItShouldNotNavigateAfterAPublishAnsweredLate', async () => {
		const answer = slowRequest(mocks.publishNow);
		const { result, unmount } = renderHook(() =>
			usePublishSubmit({
				postId: 'p-1',
				onBeforePublish: undefined,
				selectedIds: [],
				overrides: {},
				segmentKeys: [],
				imageKeys: [],
			}),
		);

		void result.current.publishNow();
		await flush();
		unmount();
		answer();
		await flush();

		expect(mocks.publishNow).toHaveBeenCalledTimes(1);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});
});
