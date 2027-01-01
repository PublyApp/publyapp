/**
 * @vitest-environment jsdom
 *
 * Behaviour-level invalidation tests for StaffJobsDeadLetterPage (#1775).
 *
 * Covers the dead-letter "Remettre en file" (Requeue) mutation: the page must
 * call `invalidateQueries` with `['staff', 'staff-jobs']` after a successful
 * requeue, and must NOT call it when the mutation rejects.
 *
 * Follows the exact pattern of `system-jobs.test.tsx`: mock heavy UI
 * primitives at the module boundary so the real component renders through
 * `Route.options.component`, and assert on the query-client spy — the
 * artefact, not an assistant.
 */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
	StaffDeadLetterRow,
	StaffDeadLettersQueryVariables,
	StaffRequeueDeadLetterInput,
} from '~/lib/query/staff-jobs';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import type { getFailureMessage } from '@org/shared-ts/lib/api-failure/to-api-failure';

/** Fake query result: only the fields the page reads, with rows already mapped
 * (`toStaffDeadLetterRows` is mocked as identity below). */
type FakeDeadLettersQuery = {
	data: { data: StaffDeadLetterRow[]; nextCursor: string | undefined };
	isPending: boolean;
	isError: boolean;
	isFetching: boolean;
	error: Error | null;
};

const mocks = vi.hoisted(() => ({
	language: 'en',
	downloadFile: vi.fn<(file: { data: BlobPart }) => void>(),
	useQuery: vi.fn<() => Record<string, unknown>>(),
	invalidateQueries:
		vi.fn<(filters: { queryKey: unknown[] }) => Promise<void>>(),
	navigate: vi.fn<(options: Record<string, unknown>) => void>(),
	requeueMutation: {
		mutateAsync:
			vi.fn<
				(input: StaffRequeueDeadLetterInput) => Promise<{ jobId: string }>
			>(),
		isPending: false,
	},
	useStaffDeadLettersQuery:
		vi.fn<
			(variables: StaffDeadLettersQueryVariables) => FakeDeadLettersQuery
		>(),
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
}));

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: () => '2026-07-14',
}));

vi.mock('@tanstack/react-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/react-query')>();
	return {
		...actual,
		useQueryClient: () => ({
			invalidateQueries: mocks.invalidateQueries,
		}),
		useQuery: () => mocks.useQuery(),
	};
});

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => routerEvents,
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
		useSearch: () => ({}) satisfies Record<string, unknown>,
	}),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			const labels: TestLabelMap = {
				'dl-page-title': 'Dead-letter jobs',
				'dl-page-description': 'Failed jobs',
				'requeue-confirm-title': 'Requeue',
				'requeue-confirm-description': 'Requeue {{jobType}}?',
				'requeue-confirm-description-generic': 'Requeue this job?',
				'requeue-note-label': 'Note',
				'dl-drawer-title': 'Details',
				'detail-last-error': 'Last error',
				'no-rows-match-title': 'No matches',
				'no-rows-match-description': 'No dead letters match.',
				'action-permission-checking': 'Checking your permissions…',
				'action-permission-denied':
					"You don't have permission for this action.",
				'common:no-value': '—',
				'common:column-attempts': 'Attempts',
				'common:column-failed-at': 'Failed at',
				'dl-empty-title': 'No dead-letter jobs',
				'dl-empty-description':
					'Failed jobs will appear here once they exhaust their attempts.',
				'common:action-requeue': 'Requeue',
				'common:cancel': 'Cancel',
			};

			let text = labels[key] ?? key;
			if (!options) {
				return text;
			}

			for (const [optionKey, value] of Object.entries(options)) {
				text = text.replaceAll(`{{${optionKey}}}`, String(value));
			}

			return text;
		},
		i18n: { language: mocks.language },
	}),
}));

vi.mock('~/lib/query/staff-jobs', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-jobs')>();
	return {
		...actual,
		useStaffJobQueueQuery: () => mocks.useQuery(),
		useStaffSystemJobDefinitionsQuery: () => mocks.useQuery(),
		useStaffDeadLetterDetailsQuery: () => mocks.useQuery(),
		invalidateStaffJobsQueries: (queryClient: {
			invalidateQueries: (arg: unknown) => void;
		}) =>
			queryClient.invalidateQueries({
				queryKey: ['staff', 'staff-jobs'],
			}),
		toStaffDeadLetterRows: vi.fn<
			(rows: StaffDeadLetterRow[] | null | undefined) => StaffDeadLetterRow[]
		>((items) => items ?? []),
		useStaffDeadLettersQuery: mocks.useStaffDeadLettersQuery,
		useStaffRequeueDeadLetterMutation: vi.fn<
			() => {
				mutateAsync: typeof mocks.requeueMutation.mutateAsync;
				isPending: boolean;
			}
		>(() => ({
			mutateAsync: mocks.requeueMutation.mutateAsync,
			isPending: mocks.requeueMutation.isPending,
		})),
	};
});

vi.mock('@org/shared-ts/lib/api-failure/to-api-failure', () => ({
	getFailureMessage: vi.fn<typeof getFailureMessage>(
		(_failure, options) => options?.fallback ?? 'An error occurred',
	),
	toApiFailure: vi.fn<(error: unknown) => { status: number }>((error) => ({
		status: (error as { status?: number })?.status ?? 500,
	})),
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/components/ui/button', () => ({
	Button: ({
		children,
		type,
		onClick,
		disabled,
		loading,
		variant,
		...props
	}: {
		children: ReactNode;
		type?: 'button' | 'submit' | 'reset';
		onClick?: () => void;
		disabled?: boolean;
		loading?: boolean;
		variant?: string;
	}) =>
		createElement(
			'button',
			{
				type: type ?? 'button',
				onClick,
				disabled: disabled || loading,
				'aria-busy': loading || undefined,
				'data-variant': variant,
				...props,
			},
			children,
		),
	buttonVariants: () => '',
}));

vi.mock('~/components/ui/confirm-dialog', () => ({
	ConfirmDialog: ({
		isOpen,
		children,
		onConfirm,
		title,
		description,
		confirmLabel,
		isPending,
	}: {
		isOpen: boolean;
		children: ReactNode;
		onConfirm?: () => void;
		title?: string;
		description?: string;
		confirmLabel?: string;
		isPending?: boolean;
	}) =>
		isOpen
			? createElement(
					'div',
					{ 'data-testid': 'requeue-confirm-dialog' },
					createElement('h2', { key: 'title' }, title),
					createElement('p', { key: 'desc' }, description),
					createElement(
						'button',
						{
							'data-testid': 'requeue-confirm',
							onClick: onConfirm,
							disabled: isPending,
						},
						confirmLabel,
					),
					children,
				)
			: null,
}));

vi.mock('~/components/ui/dropdown-menu', () => {
	const React = require('react');
	return {
		DropdownMenu: ({ children }: { children: React.ReactNode }) =>
			React.createElement('div', { 'data-testid': 'dropdown-menu' }, children),
		DropdownMenuPortal: ({ children }: { children: React.ReactNode }) =>
			React.createElement('div', {}, children),
		DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) =>
			React.createElement(
				'button',
				{ 'data-testid': 'dropdown-trigger' },
				children,
			),
		DropdownMenuContent: ({ children }: { children: React.ReactNode }) =>
			React.createElement(
				'div',
				{ 'data-testid': 'dropdown-content' },
				children,
			),
		DropdownMenuItem: ({
			children,
			onClick,
			disabled,
			title,
			'data-testid': testId,
		}: {
			children: React.ReactNode;
			onClick?: () => void;
			disabled?: boolean;
			title?: string;
			'data-testid'?: string;
		}) =>
			React.createElement(
				'button',
				{
					'data-testid': testId,
					onClick,
					disabled,
					title,
				},
				children,
			),
		DropdownMenuSeparator: () => React.createElement('hr'),
		DropdownMenuLabel: () => React.createElement('span'),
		DropdownMenuGroup: ({ children }: { children: React.ReactNode }) =>
			React.createElement('div', {}, children),
		DropdownMenuCheckboxItem: () => React.createElement('button'),
		DropdownMenuRadioGroup: ({ children }: { children: React.ReactNode }) =>
			React.createElement('div', {}, children),
		DropdownMenuRadioItem: () => React.createElement('button'),
		DropdownMenuSub: ({ children }: { children: React.ReactNode }) =>
			React.createElement('div', {}, children),
		DropdownMenuSubTrigger: ({ children }: { children: React.ReactNode }) =>
			React.createElement('button', {}, children),
		DropdownMenuSubContent: ({ children }: { children: React.ReactNode }) =>
			React.createElement('div', {}, children),
	};
});

vi.mock('~/components/table/data-table-chrome', () => ({
	DataTableCursorFooter: () => null,
}));

vi.mock('~/components/table/data-table', () => ({
	DataTable: ({
		testId,
		columns,
		rows,
		query,
		emptyTitle,
		emptyContent,
	}: {
		testId?: string;
		columns: Array<{ id: string; cell: (ctx: unknown) => ReactNode }>;
		rows: Array<{ id: string } & Record<string, unknown>>;
		query: { isPending: boolean; isError: boolean };
		emptyTitle?: string;
		emptyContent?: string;
	}) => {
		if (query.isPending) {
			return createElement('div', { 'data-testid': testId }, [
				createElement('div', { key: 'loading' }, 'Loading...'),
			]);
		}
		if (rows.length === 0) {
			return createElement('div', { 'data-testid': testId }, [
				createElement(
					'div',
					{ key: 'empty' },
					createElement('p', {}, emptyTitle),
					createElement('p', {}, emptyContent),
				),
			]);
		}
		return createElement(
			'div',
			{ 'data-testid': testId },
			rows.map((row) =>
				createElement(
					'div',
					{ key: row.id, 'data-testid': `row-${row.id}` },
					columns.map((col) =>
						createElement(
							'span',
							{ key: col.id, 'data-testid': `cell-${col.id}-${row.id}` },
							col.cell({ row: { original: row } }),
						),
					),
				),
			),
		);
	},
}));

vi.mock('./_permissions', () => ({
	useStaffJobPermissions: () => ({
		isPending: false,
		loadError: false,
		canView: true,
		canRequeue: true,
		canUpdateSystemJob: true,
		canTriggerSystemJob: true,
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () =>
		createElement('div', { 'data-testid': 'logout-redirect' }, 'logout'),
}));

vi.mock('@tabler/icons-react', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tabler/icons-react')>();
	return {
		...actual,
		IconActivity: () => createElement('span', {}, 'icon-activity'),
		IconRotateClockwise: () => createElement('span', {}, 'icon-rotate'),
		IconDots: () => createElement('span', {}, 'icon-dots'),
	};
});

vi.mock('~/components/list/list-page', async () => {
	const { FakeListPage } = await import('~/lib/testing/fake-list-page');
	return { ListPage: FakeListPage };
});

import { Route } from './dead-letter';

const DEAD_LETTER_ROWS: StaffDeadLetterRow[] = [
	{
		id: 'dl-1',
		originalJobId: null,
		jobType: 'email.send',
		attempts: 3,
		lastError: 'boom',
		externalStateStatus: null,
		triagedAt: null,
		failedAt: null,
		requeuedAsJobId: null,
		requeuedAt: null,
		tenantId: null,
	},
];

import { renderRouteComponent } from '~/__tests__/support/render-route';
import { routerEvents } from '~/__tests__/support/router-events';

import { setDeadLetterDetailQuery } from './_jobs-test-helpers';

describe('dead-letter page: query invalidation after requeue (#1775)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.invalidateQueries.mockResolvedValue(undefined);
		mocks.shouldLogoutForFailure.mockReturnValue(false);
		mocks.useStaffDeadLettersQuery.mockReturnValue({
			data: { data: DEAD_LETTER_ROWS, nextCursor: undefined },
			isPending: false,
			isError: false,
			isFetching: false,
			error: null,
		});
		setDeadLetterDetailQuery(mocks, {
			data: null,
			isPending: false,
		});
		mocks.requeueMutation.mutateAsync.mockResolvedValue({ jobId: 'job-1' });
		mocks.requeueMutation.isPending = false;
	});

	afterEach(() => {
		cleanup();
		mocks.language = 'en';
	});

	test.each([
		['fr', ';'],
		['en', ','],
	])('exports with the separator of a %s interface', (language, separator) => {
		mocks.language = language;
		renderRouteComponent(Route);

		fireEvent.click(screen.getByTestId('fake-list-export'));

		const data = mocks.downloadFile.mock.calls[0]?.[0].data;
		expect(typeof data === 'string' ? data.split('\r\n')[0] : '').toContain(
			separator,
		);
	});

	test('an empty dead-letter list shows its own empty state, not the audit-log copy', () => {
		mocks.useStaffDeadLettersQuery.mockReturnValue({
			data: { data: [], nextCursor: undefined },
			isPending: false,
			isError: false,
			isFetching: false,
			error: null,
		});

		renderRouteComponent(Route);

		expect(
			screen.getByText(
				'Failed jobs will appear here once they exhaust their attempts.',
			),
		).toBeTruthy();
		expect(screen.queryByText('No audit logs yet')).toBeNull();
	});

	test('requeue calls invalidateQueries with [staff, staff-jobs] after successful mutateAsync', async () => {
		renderRouteComponent(Route);

		// Open the row's action menu, then click the Requeue item.
		const rowTrigger = await screen.findByTestId('row-dl-1');
		fireEvent.click(rowTrigger);
		const requeueItem = await screen.findByTestId('dead-letter-requeue-dl-1');
		fireEvent.click(requeueItem);

		// The ConfirmDialog appears — click confirm.
		const confirmButton = await screen.findByTestId('requeue-confirm');
		fireEvent.click(confirmButton);

		await waitFor(() => {
			expect(mocks.requeueMutation.mutateAsync).toHaveBeenCalledWith({
				deadLetterId: 'dl-1',
				note: '',
			});
		});
		await waitFor(() => {
			expect(mocks.invalidateQueries).toHaveBeenCalledWith({
				queryKey: ['staff', 'staff-jobs'],
			});
		});
	});

	test('requeue does NOT call invalidateQueries when mutateAsync rejects', async () => {
		mocks.requeueMutation.mutateAsync.mockRejectedValue(
			new Error('Requeue failed'),
		);

		renderRouteComponent(Route);

		const rowTrigger = await screen.findByTestId('row-dl-1');
		fireEvent.click(rowTrigger);
		const requeueItem = await screen.findByTestId('dead-letter-requeue-dl-1');
		fireEvent.click(requeueItem);

		const confirmButton = await screen.findByTestId('requeue-confirm');
		fireEvent.click(confirmButton);

		await waitFor(() => {
			expect(mocks.requeueMutation.mutateAsync).toHaveBeenCalled();
		});
		await waitFor(() => {
			expect(mocks.invalidateQueries).not.toHaveBeenCalled();
		});
	});
});
