/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { CancelScheduleDialog } from './_cancel-schedule-dialog';
import { useScheduleRequest } from './_schedule-request';

const mocks = vi.hoisted(() => ({
	list: vi.fn<() => Promise<{ data: Record<string, unknown>[] }>>(),
	cancel: vi.fn<() => Promise<{ key?: string }>>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: () => ({
			posts: {
				byPostId: () => ({
					publications: { get: mocks.list },
					schedule: { delete: mocks.cancel },
				}),
			},
		}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));
vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => 'tenant-1',
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { when?: string }) =>
			options?.when ? `${key}|${options.when}` : key,
		i18n: { language: 'en' },
	}),
}));

const publication = (id: string, handle: string, status = 'scheduled') => ({
	publicationId: id,
	postId: 'post-1',
	accountDisplayHandle: handle,
	status,
	scheduledAtUtc: new Date('2027-01-12T09:30:00Z'),
	scheduledAtLocal: '2027-01-12T10:30:00',
	timeZone: 'Europe/Paris',
});

let client: QueryClient;

const Host = () => {
	const { requestSchedule, dialogProps } = useScheduleRequest();
	return (
		<>
			<h1 tabIndex={-1}>Page title</h1>
			<button
				type="button"
				data-testid="tenant-schedule-actions-pub-1"
				onClick={() => requestSchedule({ id: 'pub-1', postId: 'post-1' })}
			>
				open
			</button>
			<CancelScheduleDialog {...dialogProps} />
		</>
	);
};

const open = async () => {
	render(
		<QueryClientProvider client={client}>
			<Host />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByText('open'));
	await screen.findByRole('alertdialog');
};

const confirmButton = () =>
	screen.getByRole('button', { name: 'posts:cancel-schedule' });

beforeEach(() => {
	client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	mocks.list.mockReset();
	mocks.cancel.mockReset();
	mocks.cancel.mockResolvedValue({ key: 'post-schedule-cancelled-success' });
});
afterEach(cleanup);

describe('cancel schedule confirmation', () => {
	test('lists every account of the post, and says the post goes back to the drafts', async () => {
		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), publication('b', '@two')],
		});
		await open();
		const list = await screen.findByTestId('tenant-cancel-schedule-accounts');

		expect(within(list).getAllByRole('listitem')).toHaveLength(2);
		expect(screen.getByText('posts:cancel-schedule-to-drafts')).toBeTruthy();
		expect(
			within(list).getAllByText(/cancel-schedule-line-removed\|/),
		).toHaveLength(2);
	});

	test('with a published account it says what stays, and that the post stays out of the drafts', async () => {
		mocks.list.mockResolvedValue({
			data: [
				publication('a', '@one', 'published'),
				publication('b', '@two', 'in_progress'),
				publication('c', '@three', 'paused'),
				publication('e', '@five', 'failed'),
				publication('d', '@four'),
			],
		});
		await open();
		const list = await screen.findByTestId('tenant-cancel-schedule-accounts');

		expect(screen.getByText('posts:cancel-schedule-some-stay')).toBeTruthy();
		for (const line of ['published', 'sending', 'paused', 'failed']) {
			expect(
				within(list).getByText(`posts:cancel-schedule-line-${line}`),
			).toBeTruthy();
		}
		expect(within(list).getAllByText(/line-removed\|/)).toHaveLength(1);
	});

	test('a hundred accounts are all listed', async () => {
		mocks.list.mockResolvedValue({
			data: Array.from({ length: 100 }, (_, i) =>
				publication(`p${i}`, `@account-with-a-very-long-name-${i}`),
			),
		});
		await open();
		const list = await screen.findByTestId('tenant-cancel-schedule-accounts');

		expect(within(list).getAllByRole('listitem')).toHaveLength(100);
	});

	test('the button waits for the list, and a double click sends once', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		mocks.cancel.mockImplementation(
			() => new Promise((resolve) => setTimeout(() => resolve({}), 20)),
		);
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(confirmButton());
		fireEvent.click(confirmButton());

		await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
		expect(mocks.cancel).toHaveBeenCalledTimes(1);
	});

	test('after the answer, every list is read again', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		const spy = vi.spyOn(client, 'invalidateQueries');
		fireEvent.click(confirmButton());
		await waitFor(() => expect(spy).toHaveBeenCalled());
		const keys = spy.mock.calls.map(([filters]) =>
			JSON.stringify(filters?.queryKey),
		);

		for (const family of [
			'tenant-posts',
			'tenant-scheduled-publications',
			'tenant-publications',
		]) {
			expect(keys.some((key) => key.includes(family))).toBe(true);
		}
	});

	test('a post that is gone is all the window says, with one Close button', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		mocks.cancel.mockRejectedValue(
			Object.assign(new Error('not found'), {
				responseStatusCode: 404,
				key: 'not-found',
			}),
		);
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(confirmButton());

		await screen.findByText('posts:cancel-schedule-gone');
		const dialog = screen.getByRole('alertdialog');
		expect(within(dialog).getAllByRole('button')).toHaveLength(1);
		expect(
			within(dialog).queryByTestId('tenant-cancel-schedule-accounts'),
		).toBeNull();
		expect(within(dialog).queryByText(/to-drafts|some-stay/)).toBeNull();
		fireEvent.click(
			within(dialog).getByRole('button', { name: 'common:close' }),
		);
		await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
	});

	test('any other refusal keeps the window open, to try again or to keep', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		mocks.cancel.mockRejectedValueOnce(new Error('offline'));
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(confirmButton());

		await waitFor(() => expect(mocks.cancel).toHaveBeenCalledTimes(1));
		expect(screen.getByRole('alertdialog')).toBeTruthy();
		expect(screen.queryByText('posts:cancel-schedule-gone')).toBeNull();
		await waitFor(() =>
			expect(confirmButton().hasAttribute('disabled')).toBe(false),
		);
	});

	test('when the accounts cannot be read, the window says so with one Close button', async () => {
		mocks.list.mockRejectedValue(new Error('down'));
		await open();

		await screen.findByText('posts:cancel-schedule-load-failed');
		const dialog = screen.getByRole('alertdialog');
		expect(within(dialog).getAllByRole('button')).toHaveLength(1);
		expect(
			within(dialog).getByRole('button', { name: 'common:close' }),
		).toBeTruthy();
	});

	test('a refusal keeps the window even when the list is read again and fails', async () => {
		mocks.list
			.mockResolvedValueOnce({ data: [publication('a', '@one')] })
			.mockRejectedValue(new Error('down'));
		mocks.cancel.mockRejectedValueOnce(new Error('offline'));
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(confirmButton());

		await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(screen.getByTestId('tenant-cancel-schedule-accounts')).toBeTruthy();
		expect(screen.queryByText('posts:cancel-schedule-load-failed')).toBeNull();
	});

	test('after a refusal, every list is read again', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		mocks.cancel.mockRejectedValueOnce(new Error('offline'));
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		const spy = vi.spyOn(client, 'invalidateQueries');
		fireEvent.click(confirmButton());

		await waitFor(() => expect(spy).toHaveBeenCalled());
		expect(
			spy.mock.calls.some(([filters]) =>
				JSON.stringify(filters?.queryKey).includes('tenant-posts'),
			),
		).toBe(true);
	});

	test('a post whose list answers 404 is gone too, and the lists are read again on Close', async () => {
		mocks.list.mockRejectedValue(
			Object.assign(new Error('not found'), {
				responseStatusCode: 404,
				key: 'not-found',
			}),
		);
		await open();
		await screen.findByText('posts:cancel-schedule-gone');
		const dialog = screen.getByRole('alertdialog');
		const spy = vi.spyOn(client, 'invalidateQueries');
		fireEvent.click(
			within(dialog).getByRole('button', { name: 'common:close' }),
		);

		await waitFor(() => expect(spy).toHaveBeenCalled());
	});

	test.each([
		['no account at all', []],
		['only published accounts', [publication('a', '@one', 'published')]],
		['an account being sent', [publication('a', '@one', 'in_progress')]],
	])(
		'with %s there is nothing left to cancel, said with one Close button',
		async (_name, data) => {
			mocks.list.mockResolvedValue({ data });
			await open();

			await screen.findByText('posts:cancel-schedule-nothing-left');
			const dialog = screen.getByRole('alertdialog');
			expect(within(dialog).getAllByRole('button')).toHaveLength(1);
			expect(screen.queryByText('posts:cancel-schedule')).toBeNull();
		},
	);

	test('Keep puts the focus back on the row menu button', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(
			screen.getByRole('button', { name: 'posts:cancel-schedule-keep' }),
		);

		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByTestId('tenant-schedule-actions-pub-1'),
			),
		);
	});

	test('after a cancellation the focus goes to the page title', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(confirmButton());

		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole('heading', { name: 'Page title' }),
			),
		);
	});

	test('Keep on a later request puts the focus back on the row button, after a cancellation', async () => {
		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		await open();
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(confirmButton());
		await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

		fireEvent.click(screen.getByText('open'));
		await screen.findByTestId('tenant-cancel-schedule-accounts');
		fireEvent.click(
			screen.getByRole('button', { name: 'posts:cancel-schedule-keep' }),
		);

		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByTestId('tenant-schedule-actions-pub-1'),
			),
		);
	});
});
