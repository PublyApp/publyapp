import {
	createUntypedBoolean,
	createUntypedString,
} from '@microsoft/kiota-abstractions';
import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { toListQueryParameters } from '~/lib/query/list-query-parameters';
import type { SortOrder } from '~/lib/url-state/table-search-params';

import type {
	DeadLetterDetail,
	DeadLetterListItem,
	FindDeadLettersResponse,
	FindJobQueueItemsResponse,
	FindSystemJobDefinitionsResponse,
	JobQueueItemDetail,
	JobQueueListItem,
	RequeueDeadLetterForStaffBody,
	SystemJobDefinitionDetail,
	SystemJobDefinitionListItem,
	UpdateSystemJobDefinitionCronForStaffBody,
	UpdateSystemJobDefinitionEnabledForStaffBody,
} from '@org/client-ts/models/index';

import { staff } from './kit';

/**
 * Query seam for the A5 staff jobs dashboard (#636): the job-queue list, the
 * dead-letter list/detail/requeue, and the system-job definitions with their
 * enable / cron / trigger-now mutations.
 */

export type StaffJobQueueQueryVariables = {
	q?: string;
	status?: string;
	jobType?: string;
	tenantId?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type StaffDeadLettersQueryVariables = {
	q?: string;
	externalStateStatus?: string;
	jobType?: string;
	tenantId?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type StaffSystemJobDefinitionsQueryVariables = {
	q?: string;
	isEnabled?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	size?: number;
};

export type StaffJobQueueDetailsQueryVariables = {
	queueItemId: string;
};

export type StaffDeadLetterDetailsQueryVariables = {
	deadLetterId: string;
};

export type StaffSystemJobDefinitionDetailsQueryVariables = {
	systemJobId: string;
};

export type StaffRequeueDeadLetterInput = {
	deadLetterId: string;
	note?: string | null;
};

export type StaffUpdateSystemJobEnabledInput = {
	systemJobId: string;
	isEnabled: boolean;
};

export type StaffUpdateSystemJobCronInput = {
	systemJobId: string;
	cronExpression: string;
};

export type StaffTriggerSystemJobInput = {
	systemJobId: string;
};

export type StaffJobQueueRow = {
	id: string;
	jobType: string | null;
	status: string | null;
	priority: number | null;
	attempts: number | null;
	maxAttempts: number | null;
	nextAttemptAt: Date | null;
	lockedBy: string | null;
	lockedUntil: Date | null;
	lastError: string | null;
	tenantId: string | null;
	tenantName?: string | null;
	createdAt: Date | null;
	updatedAt: Date | null;
};

export type StaffDeadLetterRow = {
	id: string;
	originalJobId: string | null;
	jobType: string | null;
	attempts: number | null;
	lastError: string | null;
	externalStateStatus: number | null;
	triagedAt: Date | null;
	failedAt: Date | null;
	requeuedAsJobId: string | null;
	requeuedAt: Date | null;
	tenantId: string | null;
	tenantName?: string | null;
};

export type StaffSystemJobDefinitionRow = {
	id: string;
	jobKey: string | null;
	cronExpression: string | null;
	isEnabled: boolean | null;
	lastEnqueuedAt: Date | null;
	updatedAt: Date | null;
};

const normalizeString = (
	value: string | null | undefined,
): string | undefined => {
	if (typeof value !== 'string') {
		return undefined;
	}

	const trimmed = value.trim();
	if (trimmed.length === 0) {
		return undefined;
	}

	return trimmed;
};

const normalizeNullableString = (
	value: string | null | undefined,
): string | null => normalizeString(value) ?? null;

const normalizeNullableDate = (value: Date | null | undefined): Date | null => {
	if (!(value instanceof Date) || Number.isNaN(value.valueOf())) {
		return null;
	}

	return value;
};

type StaffJobQueueQueryParameters = {
	q?: string;
	status?: string;
	jobType?: string;
	tenantId?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	limit?: string;
};

export const buildFindStaffJobQueueQueryParameters = (
	variables: StaffJobQueueQueryVariables,
): StaffJobQueueQueryParameters => ({
	...toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	status: normalizeString(variables.status),
	jobType: normalizeString(variables.jobType),
	tenantId: normalizeString(variables.tenantId),
});

type StaffDeadLettersQueryParameters = {
	q?: string;
	externalStateStatus?: string;
	jobType?: string;
	tenantId?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	limit?: string;
};

export const buildFindStaffDeadLettersQueryParameters = (
	variables: StaffDeadLettersQueryVariables,
): StaffDeadLettersQueryParameters => ({
	...toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	externalStateStatus: normalizeString(variables.externalStateStatus),
	jobType: normalizeString(variables.jobType),
	tenantId: normalizeString(variables.tenantId),
});

type StaffSystemJobDefinitionsQueryParameters = {
	q?: string;
	isEnabled?: string;
	sortId?: string;
	sortOrder?: SortOrder;
	cursor?: string;
	limit?: string;
};

export const buildFindStaffSystemJobDefinitionsQueryParameters = (
	variables: StaffSystemJobDefinitionsQueryVariables,
): StaffSystemJobDefinitionsQueryParameters => ({
	...toListQueryParameters({
		q: variables.q,
		sortId: variables.sortId,
		sortOrder: variables.sortOrder,
		size: variables.size,
		pagination: { kind: 'cursor', cursor: variables.cursor },
	}),
	isEnabled: normalizeString(variables.isEnabled),
});

/**
 * The `staff-jobs` family (#2766): `getKey()` (`['staff', 'staff-jobs']`) is
 * the one prefix every mutation invalidates — lists AND details. The three
 * list/detail pairs and the four mutations are leaves of it, each reading
 * through the staff session's client.
 */
export const staffJobsApi = router(['staff', 'staff-jobs'], {
	queue: staff.query<FindJobQueueItemsResponse, StaffJobQueueQueryVariables>({
		emptyMessage: 'staff job queue result was empty',
		fetch: (client, variables) =>
			client.staff.jobs.queue.get({
				queryParameters: buildFindStaffJobQueueQueryParameters(variables),
			}),
	}),
	queueDetail: staff.query<
		JobQueueItemDetail,
		StaffJobQueueDetailsQueryVariables
	>({
		emptyMessage: 'staff job queue item result was empty',
		fetch: (client, { queueItemId }) =>
			client.staff.jobs.queue.byQueueItemId(queueItemId).get(),
	}),
	deadLetters: staff.query<
		FindDeadLettersResponse,
		StaffDeadLettersQueryVariables
	>({
		emptyMessage: 'staff dead letters result was empty',
		fetch: (client, variables) =>
			client.staff.jobs.deadLetter.get({
				queryParameters: buildFindStaffDeadLettersQueryParameters(variables),
			}),
	}),
	deadLetterDetail: staff.query<
		DeadLetterDetail,
		StaffDeadLetterDetailsQueryVariables
	>({
		emptyMessage: 'staff dead letter result was empty',
		fetch: async (client, { deadLetterId }) =>
			(await client.staff.jobs.deadLetter.byDeadLetterId(deadLetterId).get())
				?.detail,
	}),
	systemJobs: staff.query<
		FindSystemJobDefinitionsResponse,
		StaffSystemJobDefinitionsQueryVariables
	>({
		emptyMessage: 'staff system job definitions result was empty',
		fetch: (client, variables) =>
			client.staff.jobs.systemJobs.get({
				queryParameters:
					buildFindStaffSystemJobDefinitionsQueryParameters(variables),
			}),
	}),
	systemJobDetail: staff.query<
		SystemJobDefinitionDetail,
		StaffSystemJobDefinitionDetailsQueryVariables
	>({
		emptyMessage: 'staff system job definition result was empty',
		fetch: (client, { systemJobId }) =>
			client.staff.jobs.systemJobs.bySystemJobId(systemJobId).get(),
	}),
	requeueDeadLetter: staff.mutation<
		{ jobId?: string | null } | undefined,
		StaffRequeueDeadLetterInput
	>({
		run: (client, variables) => {
			const note = normalizeString(variables.note ?? undefined);

			const body: RequeueDeadLetterForStaffBody = {};
			if (note !== undefined) {
				body.note = createUntypedString(note) as typeof body.note;
			}

			return client.staff.deadLetter
				.byDeadLetterId(variables.deadLetterId)
				.requeue.post(body);
		},
		meta: {
			successMessage: 'dead-letter-requeue-success',
		},
	}),
	updateSystemJobEnabled: staff.mutation<
		SystemJobDefinitionDetail | undefined,
		StaffUpdateSystemJobEnabledInput
	>({
		run: (client, variables) => {
			const body: UpdateSystemJobDefinitionEnabledForStaffBody = {};
			body.isEnabled = createUntypedBoolean(
				variables.isEnabled,
			) as typeof body.isEnabled;

			return client.staff.jobs.systemJobs
				.bySystemJobId(variables.systemJobId)
				.enabled.patch(body);
		},
		meta: {
			successMessage: 'system-job-toggle-success',
		},
	}),
	updateSystemJobCron: staff.mutation<
		SystemJobDefinitionDetail | undefined,
		StaffUpdateSystemJobCronInput
	>({
		run: (client, variables) => {
			const cronExpression = normalizeString(variables.cronExpression);
			if (!cronExpression) {
				throw new Error('cron expression is required');
			}

			const body: UpdateSystemJobDefinitionCronForStaffBody = {};
			body.cronExpression = createUntypedString(
				cronExpression,
			) as typeof body.cronExpression;

			return client.staff.jobs.systemJobs
				.bySystemJobId(variables.systemJobId)
				.cron.patch(body);
		},
		meta: {
			successMessage: 'system-job-definition-update-success',
			validationHandledByForm: true,
		},
	}),
	triggerSystemJob: staff.mutation<
		{ jobId?: string | null; scheduledFireAt?: Date | null } | undefined,
		StaffTriggerSystemJobInput
	>({
		run: (client, variables) =>
			client.staff.jobs.systemJobs
				.bySystemJobId(variables.systemJobId)
				.trigger.post(),
		meta: {
			successMessage: 'system-job-trigger-success',
		},
	}),
});

/** Invalidates every staff-jobs query (lists + details) after any mutation. */
export const invalidateStaffJobsQueries = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) => queryClient.invalidateQueries({ queryKey: staffJobsApi.getKey() });

export const useStaffJobQueueQuery = (variables: StaffJobQueueQueryVariables) =>
	staffJobsApi.queue.useQuery({ variables });

export const useStaffDeadLettersQuery = (
	variables: StaffDeadLettersQueryVariables,
) => staffJobsApi.deadLetters.useQuery({ variables });

/** Detail fetch is only meaningful while a row is open — disabled until an id
 * is given so opening the dashboard never fans out one request per row. */
export const useStaffDeadLetterDetailsQuery = (
	deadLetterId: string | undefined,
) =>
	staffJobsApi.deadLetterDetail.useQuery({
		variables: { deadLetterId: deadLetterId ?? '' },
		enabled: Boolean(deadLetterId),
	});

export const useStaffSystemJobDefinitionsQuery = (
	variables: StaffSystemJobDefinitionsQueryVariables,
) => staffJobsApi.systemJobs.useQuery({ variables });

export const useStaffRequeueDeadLetterMutation = () =>
	staffJobsApi.requeueDeadLetter.useMutation();

export const useStaffUpdateSystemJobEnabledMutation = () =>
	staffJobsApi.updateSystemJobEnabled.useMutation();

export const useStaffUpdateSystemJobCronMutation = () =>
	staffJobsApi.updateSystemJobCron.useMutation();

export const useStaffTriggerSystemJobMutation = () =>
	staffJobsApi.triggerSystemJob.useMutation();

export const toStaffJobQueueRows = (
	items: JobQueueListItem[] | null | undefined,
): StaffJobQueueRow[] => {
	const rows: StaffJobQueueRow[] = [];

	for (const item of items ?? []) {
		const id = normalizeNullableString(item.id);
		if (!id) {
			continue;
		}

		rows.push({
			id,
			jobType: normalizeNullableString(item.jobType),
			status: normalizeNullableString(item.status),
			priority: item.priority ?? null,
			attempts: item.attempts ?? null,
			maxAttempts: item.maxAttempts ?? null,
			nextAttemptAt: normalizeNullableDate(item.nextAttemptAt),
			lockedBy: normalizeNullableString(item.lockedBy),
			lockedUntil: normalizeNullableDate(item.lockedUntil),
			lastError: normalizeNullableString(item.lastError),
			tenantId: normalizeNullableString(item.tenantId),
			tenantName: normalizeNullableString(item.tenantName),
			createdAt: normalizeNullableDate(item.createdAt),
			updatedAt: normalizeNullableDate(item.updatedAt),
		});
	}

	return rows;
};

export const toStaffDeadLetterRows = (
	items: DeadLetterListItem[] | null | undefined,
): StaffDeadLetterRow[] => {
	const rows: StaffDeadLetterRow[] = [];

	for (const item of items ?? []) {
		const id = normalizeNullableString(item.id);
		if (!id) {
			continue;
		}

		rows.push({
			id,
			originalJobId: normalizeNullableString(item.originalJobId),
			jobType: normalizeNullableString(item.jobType),
			attempts: item.attempts ?? null,
			lastError: normalizeNullableString(item.lastError),
			externalStateStatus: item.externalStateStatus ?? null,
			triagedAt: normalizeNullableDate(item.triagedAt),
			failedAt: normalizeNullableDate(item.failedAt),
			requeuedAsJobId: normalizeNullableString(item.requeuedAsJobId),
			requeuedAt: normalizeNullableDate(item.requeuedAt),
			tenantId: normalizeNullableString(item.tenantId),
			tenantName: normalizeNullableString(item.tenantName),
		});
	}

	return rows;
};

export const toStaffSystemJobDefinitionRows = (
	items: SystemJobDefinitionListItem[] | null | undefined,
): StaffSystemJobDefinitionRow[] => {
	const rows: StaffSystemJobDefinitionRow[] = [];

	for (const item of items ?? []) {
		const id = normalizeNullableString(item.id);
		if (!id) {
			continue;
		}

		rows.push({
			id,
			jobKey: normalizeNullableString(item.jobKey),
			cronExpression: normalizeNullableString(item.cronExpression),
			isEnabled: item.isEnabled ?? null,
			lastEnqueuedAt: normalizeNullableDate(item.lastEnqueuedAt),
			updatedAt: normalizeNullableDate(item.updatedAt),
		});
	}

	return rows;
};
