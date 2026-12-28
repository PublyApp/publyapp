/**
 * @vitest-environment jsdom
 */
// A schedule the server answers with no publication is not a success: the
// person stays on the form and is told nothing was scheduled.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	schedule: vi.fn<
		(input: Record<string, unknown>) => Promise<{
			postId: string;
			publications: { id: string }[];
		}>
	>(),
}));

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('@tanstack/react-router', () => ({
	useNavigate: () => mocks.navigate,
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
}));
vi.mock('~/lib/query/tenant-publications', () => ({
	invalidateTenantPublications: vi
		.fn<(qc: unknown, tenantId: string) => Promise<void>>()
		.mockResolvedValue(undefined),
	tenantPublicationsApi: { schedule: { mutationFn: mocks.schedule } },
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

import { usePublishSubmit } from './_use-publish-submit';

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

const scheduleOnce = async () => {
	const { result } = renderHook(() =>
		usePublishSubmit({
			postId: 'p-1',
			onBeforePublish: undefined,
			selectedIds: ['a'],
			overrides: {},
			segmentKeys: [],
			imageKeys: [],
		}),
	);
	await act(async () => {
		await result.current.schedule(new Date('2027-01-01T10:00:00Z'));
	});
	return result;
};

describe('usePublishSubmit', () => {
	test('a schedule answered with no publication stays on the form and says so', async () => {
		mocks.schedule.mockResolvedValue({ postId: 'p-1', publications: [] });

		const result = await scheduleOnce();

		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(result.current.failureMessage).toBe(
			'posts:schedule-nothing-scheduled',
		);
	});

	test('a schedule that made a publication goes on to the queue', async () => {
		mocks.schedule.mockResolvedValue({
			postId: 'p-1',
			publications: [{ id: 'x' }],
		});

		await scheduleOnce();

		expect(mocks.navigate).toHaveBeenCalledOnce();
	});
});
