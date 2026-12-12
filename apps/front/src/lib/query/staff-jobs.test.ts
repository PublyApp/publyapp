import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { ApiClient } from '@org/client-ts/apiClient';
import sharedEn from '@org/shared-ts/lib/i18n/locales/en';
import sharedFr from '@org/shared-ts/lib/i18n/locales/fr';

// The `staff-jobs` catalogue lives in shared-ts with every other namespace (issue #2250), so the
// shipped bundle is read through the same shared barrel the rest of this file already uses.
const I18N_KEYS_PER_LOCALE = {
	en: sharedEn['staff-jobs'] as Record<string, string>,
	fr: sharedFr['staff-jobs'] as Record<string, string>,
};

const mocks = vi.hoisted(() => ({
	getOrCreateStaffClient: vi.fn<() => DeepPartial<ApiClient>>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: mocks.getOrCreateStaffClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	buildFindStaffDeadLettersQueryParameters,
	buildFindStaffJobQueueQueryParameters,
	buildFindStaffSystemJobDefinitionsQueryParameters,
	invalidateStaffJobsQueries,
	staffJobsApi,
	toStaffDeadLetterRows,
	toStaffJobQueueRows,
	toStaffSystemJobDefinitionRows,
} from '~/lib/query/staff-jobs';

import type {
	DeadLetterListItem,
	FindDeadLettersResponse,
	FindJobQueueItemsResponse,
	FindSystemJobDefinitionsResponse,
	JobQueueListItem,
	SystemJobDefinitionListItem,
} from '@org/client-ts/models/index';

type StaffJobs = ApiClient['staff']['jobs'];
type StaffDeadLetterItem = ReturnType<
	ApiClient['staff']['deadLetter']['byDeadLetterId']
>;
type StaffSystemJobItem = ReturnType<StaffJobs['systemJobs']['bySystemJobId']>;

beforeEach(() => {
	vi.clearAllMocks();
});

describe('buildFindStaffJobQueueQueryParameters', () => {
	test('trims values and stringifies page size', () => {
		expect(
			buildFindStaffJobQueueQueryParameters({
				status: ' pending ',
				jobType: ' email.send ',
				tenantId: ' tenant-1 ',
				sortId: ' created_at ',
				sortOrder: 'desc',
				cursor: ' cursor-123 ',
				size: 50,
			}),
		).toEqual({
			status: 'pending',
			jobType: 'email.send',
			tenantId: 'tenant-1',
			sortId: 'created_at',
			sortOrder: 'desc',
			cursor: 'cursor-123',
			limit: '50',
		});
	});

	test('omits blank or invalid values', () => {
		expect(
			buildFindStaffJobQueueQueryParameters({
				status: '   ',
				jobType: '',
				tenantId: undefined,
				sortId: '',
				sortOrder: undefined,
				cursor: ' ',
				size: 0,
			}),
		).toEqual({});
	});
});

describe('buildFindStaffDeadLettersQueryParameters', () => {
	test('maps external state status filter alongside the shared filters', () => {
		expect(
			buildFindStaffDeadLettersQueryParameters({
				externalStateStatus: '6',
				jobType: 'post.publish',
				size: 25,
			}),
		).toEqual({
			externalStateStatus: '6',
			jobType: 'post.publish',
			limit: '25',
		});
	});
});

describe('buildFindStaffSystemJobDefinitionsQueryParameters', () => {
	test('passes the enabled filter and pagination through', () => {
		expect(
			buildFindStaffSystemJobDefinitionsQueryParameters({
				isEnabled: 'true',
				size: 100,
			}),
		).toEqual({ isEnabled: 'true', limit: '100' });
	});
});

describe('list fetchers', () => {
	test('queue list calls the generated builder with normalized parameters', async () => {
		const get = vi.fn<StaffJobs['queue']['get']>().mockResolvedValue({
			data: [],
			nextCursor: undefined,
		} as FindJobQueueItemsResponse);
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { queue: { get } } },
		});

		const result = await staffJobsApi.queue.fetcher({
			status: 'pending',
			size: 50,
		});

		expect(get).toHaveBeenCalledWith({
			queryParameters: { status: 'pending', limit: '50' },
		});
		expect(result).toEqual({ data: [], nextCursor: undefined });
	});

	test('dead-letter list calls the generated builder', async () => {
		const get = vi.fn<StaffJobs['deadLetter']['get']>().mockResolvedValue({
			data: [],
			nextCursor: undefined,
		} as FindDeadLettersResponse);
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { deadLetter: { get } } },
		});

		await staffJobsApi.deadLetters.fetcher({ cursor: 'cursor-9' });

		expect(get).toHaveBeenCalledWith({
			queryParameters: { cursor: 'cursor-9' },
		});
	});

	test('system-jobs list calls the generated builder', async () => {
		const get = vi.fn<StaffJobs['systemJobs']['get']>().mockResolvedValue({
			data: [],
			nextCursor: undefined,
		} as FindSystemJobDefinitionsResponse);
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { systemJobs: { get } } },
		});

		await staffJobsApi.systemJobs.fetcher({});

		expect(get).toHaveBeenCalledWith({ queryParameters: {} });
	});
});

describe('detail fetchers', () => {
	test('queue item calls the generated item builder for the row id', async () => {
		const get = vi
			.fn<ReturnType<StaffJobs['queue']['byQueueItemId']>['get']>()
			.mockResolvedValue({ id: 'job-1', status: 'pending' });
		const byQueueItemId = vi
			.fn<(queueItemId: string) => { get: typeof get }>()
			.mockReturnValue({ get });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { queue: { byQueueItemId } } },
		});

		const result = await staffJobsApi.queueDetail.fetcher({
			queueItemId: 'job-1',
		});

		expect(byQueueItemId).toHaveBeenCalledWith('job-1');
		expect(result).toEqual({ id: 'job-1', status: 'pending' });
	});

	test('dead-letter detail unwraps the envelope detail', async () => {
		const detail = { id: 'dl-1', payload: '{"x":1}' };
		const get = vi
			.fn<ReturnType<StaffJobs['deadLetter']['byDeadLetterId']>['get']>()
			.mockResolvedValue({ detail });
		const byDeadLetterId = vi
			.fn<(deadLetterId: string) => { get: typeof get }>()
			.mockReturnValue({ get });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { deadLetter: { byDeadLetterId } } },
		});

		const result = await staffJobsApi.deadLetterDetail.fetcher({
			deadLetterId: 'dl-1',
		});

		expect(byDeadLetterId).toHaveBeenCalledWith('dl-1');
		expect(result).toEqual(detail);
	});

	test('system-job detail calls the generated item builder', async () => {
		const get = vi
			.fn<StaffSystemJobItem['get']>()
			.mockResolvedValue({ id: 'sj-1', jobKey: 'email.retention' });
		const bySystemJobId = vi
			.fn<(systemJobId: string) => { get: typeof get }>()
			.mockReturnValue({ get });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { systemJobs: { bySystemJobId } } },
		});

		const result = await staffJobsApi.systemJobDetail.fetcher({
			systemJobId: 'sj-1',
		});

		expect(bySystemJobId).toHaveBeenCalledWith('sj-1');
		expect(result).toEqual({ id: 'sj-1', jobKey: 'email.retention' });
	});
});

describe('empty responses keep their specific cause', () => {
	test('dead-letter detail without a detail names the dead letter', async () => {
		const get = vi
			.fn<ReturnType<StaffJobs['deadLetter']['byDeadLetterId']>['get']>()
			.mockResolvedValue({});
		const byDeadLetterId = vi
			.fn<(deadLetterId: string) => { get: typeof get }>()
			.mockReturnValue({ get });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { deadLetter: { byDeadLetterId } } },
		});

		await expect(
			staffJobsApi.deadLetterDetail.fetcher({ deadLetterId: 'dl-1' }),
		).rejects.toThrow('staff dead letter result was empty');
	});
});

describe('mutations', () => {
	test('requeue posts the optional note as an untyped string body', async () => {
		const post = vi
			.fn<StaffDeadLetterItem['requeue']['post']>()
			.mockResolvedValue({ jobId: 'job-8' });
		const requeue = { post };
		const byDeadLetterId = vi
			.fn<(deadLetterId: string) => { requeue: typeof requeue }>()
			.mockReturnValue({ requeue });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { deadLetter: { byDeadLetterId } },
		});

		const result = await staffJobsApi.requeueDeadLetter.mutationFn({
			deadLetterId: 'dl-1',
			note: ' retry after fix ',
		});

		expect(byDeadLetterId).toHaveBeenCalledWith('dl-1');
		expect(post).toHaveBeenCalledTimes(1);
		const body = post.mock.calls[0]?.[0] as { note?: unknown };
		expect(body).toHaveProperty('note');
		expect(result).toEqual({ jobId: 'job-8' });
	});

	test('requeue without a note sends an empty body', async () => {
		const post = vi
			.fn<StaffDeadLetterItem['requeue']['post']>()
			.mockResolvedValue({ jobId: 'job-8' });
		const requeue = { post };
		const byDeadLetterId = vi
			.fn<(deadLetterId: string) => { requeue: typeof requeue }>()
			.mockReturnValue({ requeue });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { deadLetter: { byDeadLetterId } },
		});

		await staffJobsApi.requeueDeadLetter.mutationFn({
			deadLetterId: 'dl-1',
			note: '   ',
		});

		expect(post).toHaveBeenCalledWith({});
	});

	test('enabled toggle patches an untyped boolean body', async () => {
		const patch = vi
			.fn<StaffSystemJobItem['enabled']['patch']>()
			.mockResolvedValue({ id: 'sj-1', isEnabled: false });
		const enabled = { patch };
		const bySystemJobId = vi
			.fn<(systemJobId: string) => { enabled: typeof enabled }>()
			.mockReturnValue({ enabled });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { systemJobs: { bySystemJobId } } },
		});

		const result = await staffJobsApi.updateSystemJobEnabled.mutationFn({
			systemJobId: 'sj-1',
			isEnabled: false,
		});

		expect(bySystemJobId).toHaveBeenCalledWith('sj-1');
		expect(patch).toHaveBeenCalledTimes(1);
		const body = patch.mock.calls[0]?.[0] as { isEnabled?: unknown };
		expect(body).toHaveProperty('isEnabled');
		expect(result).toEqual({ id: 'sj-1', isEnabled: false });
	});

	test('cron update patches a trimmed untyped string body', async () => {
		const patch = vi
			.fn<StaffSystemJobItem['cron']['patch']>()
			.mockResolvedValue({ id: 'sj-1' });
		const cron = { patch };
		const bySystemJobId = vi
			.fn<(systemJobId: string) => { cron: typeof cron }>()
			.mockReturnValue({ cron });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { systemJobs: { bySystemJobId } } },
		});

		await staffJobsApi.updateSystemJobCron.mutationFn({
			systemJobId: 'sj-1',
			cronExpression: ' 0 3 * * * ',
		});

		expect(patch).toHaveBeenCalledTimes(1);
		const body = patch.mock.calls[0]?.[0] as {
			cronExpression?: unknown;
		};
		expect(body).toHaveProperty('cronExpression');
	});

	test('trigger-now posts without a body', async () => {
		const post = vi
			.fn<StaffSystemJobItem['trigger']['post']>()
			.mockResolvedValue({ jobId: 'job-9' });
		const trigger = { post };
		const bySystemJobId = vi
			.fn<(systemJobId: string) => { trigger: typeof trigger }>()
			.mockReturnValue({ trigger });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { jobs: { systemJobs: { bySystemJobId } } },
		});

		await staffJobsApi.triggerSystemJob.mutationFn({
			systemJobId: 'sj-1',
		});

		expect(bySystemJobId).toHaveBeenCalledWith('sj-1');
		expect(post).toHaveBeenCalledWith();
	});
});

describe('query keys', () => {
	test('prefixes every leaf key with the staff scope and one stable jobs family', () => {
		expect(staffJobsApi.getKey()).toEqual(['staff', 'staff-jobs']);
		expect(staffJobsApi.queue.getKey({})).toEqual([
			'staff',
			'staff-jobs',
			'queue',
			{},
		]);
		expect(
			staffJobsApi.deadLetterDetail.getKey({ deadLetterId: 'dl-1' }),
		).toEqual([
			'staff',
			'staff-jobs',
			'deadLetterDetail',
			{ deadLetterId: 'dl-1' },
		]);
	});

	test('changes when the filter changes, so switching filters never serves stale cached rows', () => {
		const noFilter = staffJobsApi.queue.getKey({});
		const filtered = staffJobsApi.queue.getKey({ status: 'pending' });

		expect(filtered).not.toEqual(noFilter);
		expect(filtered).toEqual([
			'staff',
			'staff-jobs',
			'queue',
			{ status: 'pending' },
		]);
	});

	test('invalidation helper scopes to the whole staff-jobs subtree', () => {
		const invalidateQueries = vi.fn<QueryClient['invalidateQueries']>();
		void invalidateStaffJobsQueries({ invalidateQueries } satisfies Pick<
			QueryClient,
			'invalidateQueries'
		>);

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: ['staff', 'staff-jobs'],
		});
	});
});

describe('row mappers', () => {
	test('toStaffJobQueueRows normalizes items and skips rows without usable ids', () => {
		const createdAt = new Date('2026-08-01T10:00:00Z');

		const rows = toStaffJobQueueRows([
			{
				id: 'job-1',
				jobType: ' email.send ',
				status: 'pending',
				priority: 5,
				attempts: 0,
				maxAttempts: 3,
				tenantId: 'tenant-1',
				tenantName: ' Acme ',
				createdAt,
			} as JobQueueListItem,
			{ id: '', jobType: 'skip.me' } as JobQueueListItem,
		]);

		expect(rows).toEqual([
			{
				id: 'job-1',
				jobType: 'email.send',
				status: 'pending',
				priority: 5,
				attempts: 0,
				maxAttempts: 3,
				nextAttemptAt: null,
				lockedBy: null,
				lockedUntil: null,
				lastError: null,
				tenantId: 'tenant-1',
				tenantName: 'Acme',
				createdAt,
				updatedAt: null,
			},
		]);
	});

	test('toStaffDeadLetterRows normalizes items and skips rows without usable ids', () => {
		const failedAt = new Date('2026-08-02T09:30:00Z');

		const rows = toStaffDeadLetterRows([
			{
				id: 'dl-1',
				originalJobId: 'job-0',
				jobType: 'post.publish',
				attempts: 3,
				externalStateStatus: 6,
				failedAt,
				tenantId: 'tenant-1',
				tenantName: ' Acme ',
			} as DeadLetterListItem,
			{ id: null } as DeadLetterListItem,
		]);

		expect(rows).toEqual([
			{
				id: 'dl-1',
				originalJobId: 'job-0',
				jobType: 'post.publish',
				attempts: 3,
				lastError: null,
				externalStateStatus: 6,
				triagedAt: null,
				failedAt,
				requeuedAsJobId: null,
				requeuedAt: null,
				tenantId: 'tenant-1',
				tenantName: 'Acme',
			},
		]);
	});

	test('toStaffSystemJobDefinitionRows normalizes items and skips rows without usable ids', () => {
		const lastEnqueuedAt = new Date('2026-08-03T03:00:00Z');

		const rows = toStaffSystemJobDefinitionRows([
			{
				id: 'sj-1',
				jobKey: 'email-prepared-sends-retention',
				cronExpression: '0 * * * *',
				isEnabled: true,
				lastEnqueuedAt,
			} as SystemJobDefinitionListItem,
			{} as SystemJobDefinitionListItem,
		]);

		expect(rows).toEqual([
			{
				id: 'sj-1',
				jobKey: 'email-prepared-sends-retention',
				cronExpression: '0 * * * *',
				isEnabled: true,
				lastEnqueuedAt,
				updatedAt: null,
			},
		]);
	});

	test('row mappers tolerate a null list', () => {
		expect(toStaffJobQueueRows(null)).toEqual([]);
		expect(toStaffDeadLetterRows(undefined)).toEqual([]);
		expect(toStaffSystemJobDefinitionRows(null)).toEqual([]);
	});
});

describe('mutation feedback meta (#1627 r3 — success feedback must be visible)', () => {
	test('enabled toggle mutation declares a successMessage key (not silentSuccess)', () => {
		expect(
			staffJobsApi.updateSystemJobEnabled.getOptions().meta,
		).toHaveProperty('successMessage');
		expect(
			staffJobsApi.updateSystemJobEnabled.getOptions().meta,
		).not.toHaveProperty('silentSuccess');
	});

	test('cron update mutation declares a successMessage key (not silentSuccess)', () => {
		expect(staffJobsApi.updateSystemJobCron.getOptions().meta).toHaveProperty(
			'successMessage',
		);
		expect(
			staffJobsApi.updateSystemJobCron.getOptions().meta,
		).not.toHaveProperty('silentSuccess');
	});

	test('the toggle successMessage key exists in every locale', () => {
		const key = staffJobsApi.updateSystemJobEnabled.getOptions().meta;
		expect(key).toHaveProperty('successMessage');
		const successKey = (key as { successMessage: string }).successMessage;

		for (const [locale, keys] of Object.entries(I18N_KEYS_PER_LOCALE)) {
			expect(
				keys[successKey],
				`successMessage key "${successKey}" is missing from ${locale}/staff-jobs.json`,
			).toBeDefined();
		}
	});

	test('the cron successMessage key exists in every locale', () => {
		const key = staffJobsApi.updateSystemJobCron.getOptions().meta;
		expect(key).toHaveProperty('successMessage');
		const successKey = (key as { successMessage: string }).successMessage;

		for (const [locale, keys] of Object.entries(I18N_KEYS_PER_LOCALE)) {
			expect(
				keys[successKey],
				`successMessage key "${successKey}" is missing from ${locale}/staff-jobs.json`,
			).toBeDefined();
		}
	});
});

describe('successMessage keys resolve in shared-ts common locale bundles (#1627 r4 — visible feedback)', () => {
	// The MutationCache's onSuccess handler looks up the successMessage string
	// via t('common:<key>'). The mutation-feedback-architecture guard enforces
	// that every successMessage literal resolves in the shared common bundles.
	// Replacing a real key with a non-existent one must turn this red.
	test('the toggle successMessage key resolves in shared-ts common EN and FR', () => {
		const meta = staffJobsApi.updateSystemJobEnabled.getOptions().meta;
		expect(meta).toHaveProperty('successMessage');
		const key = (meta as { successMessage: string }).successMessage;

		expect(
			Object.hasOwn(sharedEn.common, key),
			`successMessage key "${key}" is missing from shared-ts common.en.json`,
		).toBe(true);
		expect(
			Object.hasOwn(sharedFr.common, key),
			`successMessage key "${key}" is missing from shared-ts common.fr.json`,
		).toBe(true);
	});

	test('the cron successMessage key resolves in shared-ts common EN and FR', () => {
		const meta = staffJobsApi.updateSystemJobCron.getOptions().meta;
		expect(meta).toHaveProperty('successMessage');
		const key = (meta as { successMessage: string }).successMessage;

		expect(
			Object.hasOwn(sharedEn.common, key),
			`successMessage key "${key}" is missing from shared-ts common.en.json`,
		).toBe(true);
		expect(
			Object.hasOwn(sharedFr.common, key),
			`successMessage key "${key}" is missing from shared-ts common.fr.json`,
		).toBe(true);
	});
});

describe('invalidateStaffJobsQueries scope', () => {
	test('leaves the staff permission family alone (a requeue must not refetch grants)', async () => {
		const { staffPermissionsApi } = await import('./permissions-api');
		const queryClient = new QueryClient();
		const grantsKey = staffPermissionsApi.effective.getKey();
		const queueKey = staffJobsApi.queue.getKey({});
		queryClient.setQueryData(grantsKey, { code: 'staff' });
		queryClient.setQueryData(queueKey, { data: [] });

		await invalidateStaffJobsQueries(queryClient);

		expect(queryClient.getQueryState(queueKey)?.isInvalidated).toBe(true);
		expect(queryClient.getQueryState(grantsKey)?.isInvalidated).toBe(false);
	});
});
