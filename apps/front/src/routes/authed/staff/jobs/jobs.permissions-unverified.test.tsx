/**
 * @vitest-environment jsdom
 *
 * The scope request FAILS: the rights are unknown, not refused. Both job pages
 * keep their entries greyed and say « Permissions not verified », never « No
 * permission ». Only the network layer is faked; the hook and the tables are real.
 */
import {
	QueryClient,
	QueryClientProvider,
	type QueryClient as QueryClientType,
} from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => routerEvents,
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => vi.fn<(options: { to: string }) => void>(),
		useSearch: () => ({}),
	}),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) =>
			({
				'action-permission-checking': 'Checking your permissions…',
				'action-permission-denied': 'No permission',
				'action-permission-unverified': 'Permissions not verified',
				'staff-jobs:action-edit-cron': 'Edit schedule',
				'staff-jobs:action-trigger-now': 'Run now',
				'common:action-requeue': 'Requeue',
				'common:action-inspect': 'Inspect',
			})[key] ?? key,
		i18n: { language: 'en' },
	}),
}));

vi.mock('~/lib/api-client/client-manager', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/api-client/client-manager')>();
	const list = (data: unknown[]) => async () => ({
		data,
		nextCursor: null,
		totalCount: data.length,
	});
	const client = {
		auth: {
			scopeAuthData: {
				get: () => Promise.reject(new Error('scope unavailable')),
			},
		},
		staff: {
			jobs: {
				deadLetter: {
					get: list([
						{
							id: 'dl-1',
							jobType: 'SendEmailJob',
							attempts: 3,
							lastError: 'boom',
							failedAt: new Date('2026-01-01T00:00:00Z'),
						},
					]),
				},
				queue: { get: list([]) },
				systemJobs: {
					get: list([
						{
							id: 'sj-1',
							jobKey: 'email.send',
							cronExpression: '0 * * * *',
							isEnabled: true,
						},
					]),
				},
			},
		},
	};
	return {
		...actual,
		getClientManager: () => ({
			getOrCreateStaffClient: () => client,
			getOrCreateClient: () => client,
		}),
	};
});

import { routerEvents } from '~/__tests__/support/router-events';

import { Route as DeadLetterRoute } from './dead-letter';
import { Route as SystemJobsRoute } from './system-jobs';

const DeadLetterPage = routeComponent(DeadLetterRoute);
const SystemJobsPage = routeComponent(SystemJobsRoute);

let queryClient: QueryClientType;

beforeEach(() => {
	queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
});

afterEach(() => {
	cleanup();
	document.getElementById('app-shell-page-panel')?.remove();
});

const renderPage = (Page: ComponentType) =>
	render(
		<QueryClientProvider client={queryClient}>
			<div id="app-shell-page-panel" />
			<Page />
		</QueryClientProvider>,
	);

const expectUnverified = (item: HTMLElement) => {
	expect(item.getAttribute('aria-disabled')).toBe('true');
	expect(item.textContent).toContain('Permissions not verified');
	expect(item.textContent).not.toContain('No permission');
};

describe('job pages when the rights could not be loaded', () => {
	test('dead-letter: Requeue is greyed with the unverified reason', async () => {
		renderPage(DeadLetterPage);
		fireEvent.click(
			await screen.findByRole('button', { name: 'SendEmailJob' }),
		);

		expectUnverified(await screen.findByTestId('dead-letter-requeue-dl-1'));
	});

	test('system jobs: Edit schedule and Run now are greyed with the unverified reason', async () => {
		renderPage(SystemJobsPage);
		const trigger = await screen.findByRole('button', { name: 'email.send' });
		fireEvent.click(trigger);
		await screen.findByRole('menu');

		expectUnverified(await screen.findByTestId('system-job-edit-cron-sj-1'));
		expectUnverified(await screen.findByTestId('system-job-trigger-sj-1'));
	});
});
