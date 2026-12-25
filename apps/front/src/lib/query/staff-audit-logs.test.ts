import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';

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
	buildFindStaffAuditLogsQueryParameters,
	staffAuditLogsApi,
	toStaffAuditLogRows,
	type StaffAuditLogsQueryVariables,
} from '~/lib/query/staff-audit-logs';
import { getBrowserTimeZone } from '~/utils/format-time';

import type { ApiClient } from '@org/client-ts/apiClient';
import type {
	AuditLogDetail,
	AuditLogListItem,
	FindAuditLogsResponse,
	GetAuditLogActionsResponse,
} from '@org/client-ts/models/index';

const fetchLogs = (variables: StaffAuditLogsQueryVariables) =>
	new QueryClient().query(staffAuditLogsApi.logs.getFetchOptions(variables));

beforeEach(() => {
	vi.clearAllMocks();
});

describe('buildFindStaffAuditLogsQueryParameters', () => {
	test('trims values, joins action filters as CSV, and stringifies page size', () => {
		expect(
			buildFindStaffAuditLogsQueryParameters({
				actions: [' user.created ', 'tenant.updated', ''],
				startDate: ' 2026-01-01 ',
				endDate: ' 2026-01-31 ',
				timeZone: ' Indian/Antananarivo ',
				sortId: ' created_at ',
				sortOrder: 'desc',
				cursor: ' cursor-123 ',
				size: 50,
			}),
		).toEqual({
			actions: 'user.created,tenant.updated',
			startDate: '2026-01-01',
			endDate: '2026-01-31T23:59:59',
			timeZone: 'Indian/Antananarivo',
			sortId: 'created_at',
			sortOrder: 'desc',
			cursor: 'cursor-123',
			limit: '50',
		});
	});

	test('sends a bare end date at end-of-day so the API keeps the full end day', () => {
		expect(
			buildFindStaffAuditLogsQueryParameters({ endDate: '2026-01-31' }),
		).toEqual({ endDate: '2026-01-31T23:59:59' });
	});

	test('passes an already-qualified end timestamp through unchanged', () => {
		expect(
			buildFindStaffAuditLogsQueryParameters({
				endDate: '2026-01-31T15:00:00Z',
			}),
		).toEqual({ endDate: '2026-01-31T15:00:00Z' });
	});

	test('omits blank or invalid values', () => {
		expect(
			buildFindStaffAuditLogsQueryParameters({
				actions: [],
				startDate: '   ',
				endDate: '',
				sortId: '',
				sortOrder: undefined,
				cursor: ' ',
				size: 0,
			}),
		).toEqual({});
	});
});

describe('staffAuditLogsApi.logs', () => {
	test('fetches the requested page with the normalized query parameters', async () => {
		const get = vi
			.fn<ApiClient['staff']['auditLogs']['get']>()
			.mockResolvedValue({
				data: [],
				nextCursor: undefined,
			} as FindAuditLogsResponse);
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { auditLogs: { get } },
		});

		const result = await fetchLogs({
			actions: ['user.created', 'tenant.updated'],
			startDate: '2026-01-01',
			endDate: '2026-01-31',
			sortId: 'created_at',
			sortOrder: 'desc',
			cursor: 'cursor-123',
			size: 50,
		});

		expect(get).toHaveBeenCalledTimes(1);
		expect(get).toHaveBeenCalledWith({
			queryParameters: {
				actions: 'user.created,tenant.updated',
				startDate: '2026-01-01',
				endDate: '2026-01-31T23:59:59',
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-123',
				limit: '50',
			},
		});
		expect(result).toEqual({ data: [], nextCursor: undefined });
	});

	test('strips empty filter values from the request', async () => {
		const get = vi
			.fn<ApiClient['staff']['auditLogs']['get']>()
			.mockResolvedValue({
				data: [],
				nextCursor: undefined,
			} as FindAuditLogsResponse);
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { auditLogs: { get } },
		});

		await fetchLogs({});

		expect(get).toHaveBeenCalledWith({ queryParameters: {} });
	});

	test('throws the list-specific cause when the API returns no page', async () => {
		const get = vi
			.fn<ApiClient['staff']['auditLogs']['get']>()
			.mockResolvedValue(undefined);
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { auditLogs: { get } },
		});

		await expect(fetchLogs({})).rejects.toThrow(
			'staff audit logs result was empty',
		);
	});
});

describe('staffAuditLogsApi.detail', () => {
	test('fetching the row calls the generated item builder for the log id', async () => {
		const get = vi
			.fn<ReturnType<ApiClient['staff']['auditLogs']['byLogId']>['get']>()
			.mockResolvedValue({ id: 'log-1' } as AuditLogDetail);
		const byLogId = vi
			.fn<(logId: string) => { get: typeof get }>()
			.mockReturnValue({ get });
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { auditLogs: { byLogId } },
		});

		const result = await new QueryClient().query(
			staffAuditLogsApi.detail.getFetchOptions({ logId: 'log-1' }),
		);

		expect(byLogId).toHaveBeenCalledTimes(1);
		expect(byLogId).toHaveBeenCalledWith('log-1');
		expect(get).toHaveBeenCalledTimes(1);
		expect(result).toEqual({ id: 'log-1' });
	});
});

describe('staffAuditLogsApi.actions', () => {
	test('fetching the registry calls the generated actions builder', async () => {
		const get = vi
			.fn<ApiClient['staff']['auditLogs']['actions']['get']>()
			.mockResolvedValue({
				actions: ['user.created'],
			} as GetAuditLogActionsResponse);
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { auditLogs: { actions: { get } } },
		});

		const result = await new QueryClient().query(
			staffAuditLogsApi.actions.getFetchOptions(undefined),
		);

		expect(get).toHaveBeenCalledTimes(1);
		expect(result).toEqual({ actions: ['user.created'] });
	});
});

describe('staffAuditLogsApi.exportLogs', () => {
	test('sends the current filters and an end-of-day end date', async () => {
		const get = vi
			.fn<ApiClient['staff']['auditLogs']['exportEscaped']['get']>()
			.mockResolvedValue(new ArrayBuffer(8));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { auditLogs: { exportEscaped: { get } } },
		});

		const result = await staffAuditLogsApi.exportLogs.mutationFn({
			format: 'csv',
			language: 'fr',
			q: '  jane ',
			unknownActor: true,
			actions: ['user.created', 'tenant.updated'],
			startDate: '2026-01-01',
			endDate: '2026-01-31',
		});

		expect(get).toHaveBeenCalledTimes(1);
		expect(get).toHaveBeenCalledWith({
			queryParameters: {
				format: 'csv',
				q: 'jane',
				unknownActor: 'true',
				actions: 'user.created,tenant.updated',
				startDate: '2026-01-01',
				endDate: '2026-01-31T23:59:59',
				// The export covers the same local days as the list.
				timeZone: getBrowserTimeZone(),
				language: 'fr',
			},
		});
		expect(result).toBeInstanceOf(ArrayBuffer);
	});

	test('omits empty filters from the export query parameters', async () => {
		const get = vi
			.fn<ApiClient['staff']['auditLogs']['exportEscaped']['get']>()
			.mockResolvedValue(new ArrayBuffer(8));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { auditLogs: { exportEscaped: { get } } },
		});

		await staffAuditLogsApi.exportLogs.mutationFn({
			format: 'json',
			language: 'en',
		});

		expect(get).toHaveBeenCalledWith({
			queryParameters: {
				format: 'json',
				timeZone: getBrowserTimeZone(),
				language: 'en',
			},
		});
	});
});

describe('query keys', () => {
	test('prefixes every leaf with the staff scope and one stable audit-logs family', () => {
		expect(staffAuditLogsApi.getKey()).toEqual(['staff', 'staff-audit-logs']);
		expect(staffAuditLogsApi.logs.getKey({})).toEqual([
			'staff',
			'staff-audit-logs',
			'logs',
			{},
		]);
		expect(staffAuditLogsApi.actions.getKey()).toEqual([
			'staff',
			'staff-audit-logs',
			'actions',
		]);
		expect(staffAuditLogsApi.detail.getKey({ logId: 'log-1' })).toEqual([
			'staff',
			'staff-audit-logs',
			'detail',
			{ logId: 'log-1' },
		]);
	});

	test('changes when the date filter changes, so switching dates never serves stale cached rows', () => {
		const noFilter = staffAuditLogsApi.logs.getKey({});
		const filtered = staffAuditLogsApi.logs.getKey({
			startDate: '2026-01-01',
			endDate: '2026-01-31',
		});

		expect(filtered).not.toEqual(noFilter);
		expect(filtered).toEqual([
			'staff',
			'staff-audit-logs',
			'logs',
			{ startDate: '2026-01-01', endDate: '2026-01-31' },
		]);
	});
});

describe('toStaffAuditLogRows', () => {
	test('normalizes API items and skips rows without usable ids', () => {
		const createdAt = new Date('2026-07-02T08:30:00Z');

		const rows = toStaffAuditLogRows([
			{
				id: 'log-1',
				userId: 'user-1',
				userName: ' Ada Lovelace ',
				userEmail: ' ada@example.com ',
				action: ' tenant.updated ',
				targetId: 'tenant-1',
				ipAddress: ' 10.0.0.1 ',
				createdAt,
			} as AuditLogListItem,
			{
				id: '',
				userId: 'user-2',
				userName: 'Skip',
				userEmail: 'skip@example.com',
				action: 'user.created',
			} as AuditLogListItem,
		]);

		expect(rows).toEqual([
			{
				id: 'log-1',
				userId: 'user-1',
				action: 'tenant.updated',
				userName: 'Ada Lovelace',
				userEmail: 'ada@example.com',
				ipAddress: '10.0.0.1',
				targetId: 'tenant-1',
				createdAt,
			},
		]);
	});

	test('preserves a null userId for an unknown-account event', () => {
		const createdAt = new Date('2026-07-02T08:30:00Z');

		const rows = toStaffAuditLogRows([
			{
				id: 'log-unknown',
				userId: null,
				userName: '(unknown)',
				userEmail: '(unknown)',
				action: 'auth.login.failed',
				targetId: null,
				ipAddress: '127.0.0.1',
				createdAt,
			} as AuditLogListItem,
		]);

		expect(rows).toEqual([
			{
				id: 'log-unknown',
				userId: null,
				action: 'auth.login.failed',
				userName: '(unknown)',
				userEmail: '(unknown)',
				ipAddress: '127.0.0.1',
				targetId: null,
				createdAt,
			},
		]);
	});
});
