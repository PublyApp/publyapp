/**
 * @vitest-environment jsdom
 */
// A save refused because the chosen project is gone: the field says so and the
// project list is read again.
import { act, cleanup, renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { tenantProjectsApi } from '~/lib/query/tenant-projects';

const mocks = vi.hoisted(() => ({
	savePost: vi.fn<(input: Record<string, unknown>) => Promise<void>>(),
	clearSelection: vi.fn<() => void>(),
	invalidateQueries: vi.fn<(filters: { queryKey: unknown }) => Promise<void>>(),
}));

vi.mock('@tanstack/react-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/react-query')>()),
	useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));
vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ navigate: vi.fn<() => Promise<void>>() }),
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
	savePost: mocks.savePost,
	useDeleteTenantPostMutation: () => ({ mutateAsync: vi.fn<() => void>() }),
}));
vi.mock('./_use-raise-session-end', () => ({
	useRaiseSessionEnd: () => () => false,
}));

import { useEditPostActions } from './_use-edit-post-actions';
import type { PostFormValues } from './_use-edit-segment-images';

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('useEditPostActions when the chosen project is gone', () => {
	test('shows the sentence on the project field and reads the projects again', async () => {
		mocks.savePost.mockRejectedValue({
			status: 422,
			responseStatusCode: 422,
			title: 'Project does not exist for this tenant',
			translationKey: 'post-project-gone',
			errors: { projectId: ['This project no longer exists.'] },
		});
		const { result } = renderHook(() => {
			const methods = useForm<PostFormValues>({
				defaultValues: { body: 'text', projectId: 'p-gone', segments: [] },
			});
			return {
				methods,
				actions: useEditPostActions({
					methods,
					postId: 'p-1',
					tenantId: 't-1',
					hasStoredSegments: false,
					canGoBack: false,
					onProjectDropped: mocks.clearSelection,
				}),
			};
		});

		const setError = vi.spyOn(result.current.methods, 'setError');

		await act(async () => {
			await result.current.actions.onSubmit();
		});

		expect(setError).toHaveBeenCalledWith('projectId', {
			message: 'This project no longer exists.',
		});
		expect(mocks.invalidateQueries).toHaveBeenCalledWith({
			queryKey: tenantProjectsApi.list.getKey({ tenantId: 't-1' }),
		});
		expect(result.current.methods.getValues('projectId')).toBeNull();
		expect(mocks.clearSelection).toHaveBeenCalledOnce();

		// The next save carries no project, so it is not refused again.
		mocks.savePost.mockResolvedValue(undefined);
		// The mounted project field clears its own error when it is revalidated.
		act(() => result.current.methods.clearErrors('projectId'));
		await act(async () => {
			await result.current.actions.onSubmit();
		});
		expect(mocks.savePost).toHaveBeenLastCalledWith(
			expect.objectContaining({ projectId: null }),
		);
	});
});
