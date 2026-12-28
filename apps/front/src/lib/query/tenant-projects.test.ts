import { QueryClient } from '@tanstack/react-query';
import { describe, expect, test, vi } from 'vitest';

import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import { refreshProjectsWhenGone, tenantProjectsApi } from './tenant-projects';

const goneRefusal: ApiFailure = {
	kind: 'validation',
	status: 422,
	translationKey: 'post-project-gone',
	detail: undefined,
	title: undefined,
	fieldErrors: { projectId: ['This project no longer exists.'] },
	extensions: {},
};

describe('refreshProjectsWhenGone', () => {
	test('a post refused for its gone project makes the picker read the projects again', async () => {
		const queryClient = new QueryClient();
		const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

		await expect(
			refreshProjectsWhenGone(goneRefusal, queryClient, 'tenant-1'),
		).resolves.toBe(true);

		expect(invalidate).toHaveBeenCalledWith({
			queryKey: tenantProjectsApi.list.getKey({ tenantId: 'tenant-1' }),
		});
	});

	test('any other refusal leaves the projects alone', async () => {
		const queryClient = new QueryClient();
		const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

		await expect(
			refreshProjectsWhenGone(
				{ ...goneRefusal, translationKey: 'not-found' },
				queryClient,
				'tenant-1',
			),
		).resolves.toBe(false);

		expect(invalidate).not.toHaveBeenCalled();
	});
});
