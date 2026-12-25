/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { StaffAuditLogExportInput } from '~/lib/query/staff-audit-logs';
import type { downloadFile } from '~/utils/download-file';

const mocks = vi.hoisted(() => ({
	language: 'en',
	mutateAsync:
		vi.fn<
			(input: StaffAuditLogExportInput) => Promise<ArrayBuffer | undefined>
		>(),
	downloadFile: vi.fn<typeof downloadFile>(),
	toastError: vi.fn<(message: string, description?: string) => void>(),
	toastSuccess: vi.fn<(message: string, description?: string) => void>(),
}));

vi.mock('~/lib/query/staff-audit-logs', () => ({
	useExportStaffAuditLogsMutation: () => ({
		mutateAsync: mocks.mutateAsync,
		isPending: false,
	}),
}));

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: {
			language: mocks.language,
			getFixedT: () => (key: string) => key,
			t: (key: string) => key,
		},
	}),
}));

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: (_date: Date) => '2026-01-02',
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: async () => undefined,
	toastLocalMutationResult: {
		error: (message: string, description?: string) =>
			mocks.toastError(message, description),
		success: (message: string, description?: string) =>
			mocks.toastSuccess(message, description),
	},
}));

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';

import { AuditLogExportDrawer } from './_audit-log-export-drawer';

const renderDrawer = (props?: { filters?: { actions?: string[] } }) =>
	render(
		<AuditLogExportDrawer
			isOpen
			filters={props?.filters ?? {}}
			onOpenChange={() => undefined}
			onAuthFailure={() => undefined}
		/>,
	);

describe('AuditLogExportDrawer', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.language = 'en';
	});

	// The drawer renders into a Base UI portal; without explicit cleanup the
	// previous test's mounted drawer bleeds into the next one (multiple
	// `audit-log-export-format-trigger` nodes, etc.) and the second test's
	// wait-for-error assertion times out waiting on a closed drawer that was
	// already replaced. The reports test file already does this — see
	// reports.test.tsx afterEach.
	afterEach(() => {
		cleanup();
	});

	test('asks for the French CSV separator from a French interface', async () => {
		mocks.language = 'fr';
		mocks.mutateAsync.mockResolvedValueOnce(new ArrayBuffer(8));
		renderDrawer();

		fireEvent.click(screen.getByRole('button', { name: /export$/i }));

		await waitFor(() => {
			expect(mocks.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({ format: 'csv', language: 'fr' }),
			);
		});
	});

	test('exports CSV with the current filters and downloads the response', async () => {
		const filters = {
			q: 'jane',
			unknownActor: true,
			actions: ['user.created'],
			startDate: '2026-01-01',
			endDate: '2026-01-31',
		};
		mocks.mutateAsync.mockResolvedValueOnce(new ArrayBuffer(8));
		renderDrawer({ filters });

		fireEvent.click(screen.getByRole('button', { name: /export$/i }));

		await waitFor(() => {
			expect(mocks.mutateAsync).toHaveBeenCalledWith({
				format: 'csv',
				language: 'en',
				q: 'jane',
				unknownActor: true,
				actions: ['user.created'],
				startDate: '2026-01-01',
				endDate: '2026-01-31',
			});
			expect(mocks.downloadFile).toHaveBeenCalledWith({
				data: expect.any(ArrayBuffer),
				fileName: 'audit-logs-2026-01-02.csv',
				mimeType: 'text/csv',
			});
		});
		expect(mocks.toastSuccess).toHaveBeenCalled();
	});

	test('exports JSON with .json extension and application/json MIME (issue #2035)', async () => {
		mocks.mutateAsync.mockResolvedValueOnce(new ArrayBuffer(8));
		renderDrawer();

		fireEvent.click(screen.getByTestId('audit-log-export-format-trigger'));
		const jsonOption = await screen.findByRole('option', { name: 'JSON' });
		const jsonRow = jsonOption.closest('[data-slot="select-item"]');
		expect(jsonRow).not.toBeNull();
		fireEvent.mouseMove(jsonRow as HTMLElement);
		fireEvent.mouseDown(jsonRow as HTMLElement);
		fireEvent.click(jsonRow as HTMLElement);

		fireEvent.click(screen.getByRole('button', { name: /export$/i }));

		await waitFor(() => {
			expect(mocks.mutateAsync).toHaveBeenCalledWith({
				format: 'json',
				language: 'en',
				actions: undefined,
				startDate: undefined,
				endDate: undefined,
			});
			expect(mocks.downloadFile).toHaveBeenCalledWith({
				data: expect.any(ArrayBuffer),
				fileName: 'audit-logs-2026-01-02.json',
				mimeType: 'application/json',
			});
		});
		expect(mocks.toastSuccess).toHaveBeenCalled();
	});

	test('reports an empty export response without downloading', async () => {
		mocks.mutateAsync.mockResolvedValueOnce(undefined);
		renderDrawer();

		fireEvent.click(screen.getByRole('button', { name: /export$/i }));

		await waitFor(() => {
			expect(mocks.toastError).toHaveBeenCalled();
		});
		expect(mocks.downloadFile).not.toHaveBeenCalled();
	});
});
