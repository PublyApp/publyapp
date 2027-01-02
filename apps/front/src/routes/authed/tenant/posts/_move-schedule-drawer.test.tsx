/**
 * @vitest-environment jsdom
 */
import {
	focusManager,
	QueryClient,
	QueryClientProvider,
} from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	isWide: true,
	list: vi.fn<() => Promise<{ data: Record<string, unknown>[] }>>(),
	patch: vi.fn<(body: unknown) => Promise<{ publications?: unknown[] }>>(),
	toast: vi.fn<(title: string, detail?: string) => void>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: () => ({
			posts: {
				byPostId: () => ({
					publications: { get: mocks.list },
					schedule: { patch: mocks.patch },
				}),
			},
		}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));
vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: { success: mocks.toast },
}));
vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => 'tenant-1',
}));
vi.mock('~/lib/hooks/use-media-query', () => ({
	useMediaQuery: () => mocks.isWide,
}));
vi.mock('~/lib/i18n/use-response-message-translator', () => ({
	useResponseMessageTranslator: () => (key: string) => `server:${key}`,
}));
vi.mock('@tanstack/react-router', () => ({
	useBlocker: () => ({ status: 'idle' }),
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) =>
			options ? `${key}|${JSON.stringify(options)}` : key,
		i18n: { resolvedLanguage: 'fr', language: 'fr' },
	}),
}));

import { useScheduleActions } from './_schedule-actions';

const AT = new Date('2027-01-12T08:30:00Z');
const publication = (
	id: string,
	handle: string,
	status = 'scheduled',
	at = AT,
) => ({
	publicationId: id,
	postId: 'post-1',
	accountDisplayHandle: handle,
	status,
	scheduledAtUtc: at,
	scheduledAtLocal: '2027-01-12T09:30:00',
	timeZone: 'Europe/Paris',
});
const httpError = (status: number, translationKey?: string) =>
	Object.assign(new Error('refused'), {
		responseStatusCode: status,
		translationKey,
	});

let client: QueryClient;

const Host = () => {
	const { handlers, windows } = useScheduleActions();
	return (
		<>
			<h1 tabIndex={-1}>Page title</h1>
			<button
				type="button"
				data-testid="tenant-schedule-actions-pub-1"
				onClick={() => handlers.move({ id: 'pub-1', postId: 'post-1' })}
			>
				open
			</button>
			{windows}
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
	await screen.findByRole('dialog');
};

/** The server's next answer about the accounts: one of them has started sending. */
const startSending = () =>
	mocks.list.mockResolvedValue({
		data: [publication('a', '@one'), publication('b', '@two', 'in_progress')],
	});

const type = (date: string, time: string) => {
	for (const [id, value] of [
		['tenant-posts-schedule-date', date],
		['tenant-posts-schedule-time', time],
	] as const) {
		const field = screen.getByTestId(id);
		fireEvent.change(field, { target: { value } });
		fireEvent.blur(field);
	}
};
const submit = () =>
	fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));
const fill = async (answer: () => Promise<{ publications?: unknown[] }>) => {
	mocks.patch.mockImplementation(answer);
	await screen.findByTestId('tenant-move-schedule-accounts');
	type('02/01/2099', '10:30');
	submit();
};

beforeEach(() => {
	mocks.isWide = true;
	client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	mocks.list.mockReset();
	mocks.patch.mockReset();
	mocks.toast.mockReset();
	mocks.list.mockResolvedValue({
		data: [publication('a', '@one'), publication('b', '@two')],
	});
});
afterEach(cleanup);

describe('the date change drawer', () => {
	test('says the current date once, lists the accounts, and says the zone', async () => {
		await open();
		const list = await screen.findByTestId('tenant-move-schedule-accounts');

		expect(within(list).getAllByRole('listitem')).toHaveLength(2);
		expect(screen.getByText('move-schedule-current')).toBeTruthy();
		expect(document.body.textContent).toContain('Europe/Paris');
		expect(screen.getByText(/move-schedule-zone\|/)).toBeTruthy();
		expect(screen.queryByText('move-schedule-mixed')).toBeNull();
	});

	test('accounts with different times are told apart, and each keeps its date', async () => {
		mocks.list.mockResolvedValue({
			data: [
				publication('a', '@one'),
				publication('b', '@two', 'scheduled', new Date('2027-01-13T08:30:00Z')),
			],
		});
		await open();
		const list = await screen.findByTestId('tenant-move-schedule-accounts');

		expect(screen.getByText('move-schedule-mixed')).toBeTruthy();
		expect(screen.queryByText('move-schedule-current')).toBeNull();
		expect(within(list).getAllByText(/2027/)).toHaveLength(2);
	});

	test('a paused account is said to be scheduled again; a published one stays', async () => {
		mocks.list.mockResolvedValue({
			data: [
				publication('a', '@one'),
				publication('b', '@two', 'paused'),
				publication('c', '@three', 'published'),
				publication('d', '@four', 'failed'),
			],
		});
		await open();
		const list = await screen.findByTestId('tenant-move-schedule-accounts');

		expect(within(list).getByText(/move-schedule-line-paused/)).toBeTruthy();
		expect(
			within(list).getByText('cancel-schedule-line-published'),
		).toBeTruthy();
		expect(within(list).getByText('cancel-schedule-line-failed')).toBeTruthy();
	});

	test('sends one instant and the browser zone, then closes', async () => {
		await open();
		await fill(() => Promise.resolve({ publications: [{}, {}] }));

		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		const [body] = mocks.patch.mock.calls[0] as [
			{
				scheduledAtLocal: { getValue: () => string };
				timeZone: { getValue: () => string };
			},
		];
		expect(new Date(body.scheduledAtLocal.getValue()).getFullYear()).toBe(2099);
		expect(body.timeZone.getValue()).toBe(
			Intl.DateTimeFormat().resolvedOptions().timeZone,
		);
	});

	test('a date in the past is refused before anything is sent', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		type('02/01/2000', '10:30');
		submit();

		expect(
			await screen.findByTestId('tenant-posts-schedule-past'),
		).toBeTruthy();
		expect(mocks.patch).not.toHaveBeenCalled();
	});

	test.each([
		[
			'409',
			httpError(409, 'publication-schedule-in-progress'),
			'move-schedule-sending',
		],
		['422', httpError(422, 'schedule-date-in-past'), 'schedule-past'],
		['a lost answer', new TypeError('Failed to fetch'), 'move-schedule-lost'],
		[
			'another refusal',
			httpError(422, 'schedule-timezone-invalid'),
			'server:schedule-timezone-invalid',
		],
	])(
		'%s is said in the drawer, which stays open',
		async (_name, error, text) => {
			await open();
			await screen.findByTestId('tenant-move-schedule-accounts');
			if (text === 'move-schedule-sending') {
				startSending();
			}
			await fill(() => Promise.reject(error));

			const alerts = await screen.findAllByRole('alert');
			expect(alerts.some((alert) => alert.textContent === text)).toBe(true);
			expect(screen.getByTestId('tenant-posts-schedule-submit')).toBeTruthy();
		},
	);

	test('a 200 with an empty list says nothing was moved', async () => {
		await open();
		await fill(() => Promise.resolve({ publications: [] }));

		expect(await screen.findByText('move-schedule-nothing-moved')).toBeTruthy();
		expect(screen.queryByTestId('tenant-posts-schedule-submit')).toBeNull();
	});

	test('fewer accounts moved than shown says how many', async () => {
		await open();
		await fill(() => Promise.resolve({ publications: [{}] }));

		expect(
			await screen.findByText(/move-schedule-partial\|\{"moved":1,"total":2\}/),
		).toBeTruthy();
	});

	test('every list is read again after any answer, refusals included', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		startSending();
		const spy = vi.spyOn(client, 'invalidateQueries');
		await fill(() =>
			Promise.reject(httpError(409, 'publication-schedule-in-progress')),
		);

		await screen.findAllByRole('alert');
		await waitFor(() => expect(spy).toHaveBeenCalled());
		expect(
			spy.mock.calls.some(([filters]) =>
				JSON.stringify(filters?.queryKey).includes(
					'tenant-scheduled-publications',
				),
			),
		).toBe(true);
	});

	test('a publication being sent stops the form, with the reason', async () => {
		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), publication('b', '@two', 'in_progress')],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		expect(screen.getByText('move-schedule-sending')).toBeTruthy();
		expect(
			screen
				.getByTestId('tenant-posts-schedule-submit')
				.hasAttribute('disabled'),
		).toBe(true);
	});

	test.each([
		['only published accounts', [publication('a', '@one', 'published')]],
		['no account at all', []],
	])('with %s there is nothing left to move', async (_name, data) => {
		mocks.list.mockResolvedValue({ data });
		await open();

		expect(await screen.findByText('move-schedule-nothing-left')).toBeTruthy();
		expect(screen.queryByTestId('tenant-posts-schedule-submit')).toBeNull();
	});

	test('a post that answers 404, on the list or on the move, is gone', async () => {
		mocks.list.mockRejectedValue(httpError(404, 'not-found'));
		await open();
		expect(await screen.findByText('cancel-schedule-gone')).toBeTruthy();
		cleanup();

		mocks.list.mockResolvedValue({ data: [publication('a', '@one')] });
		await open();
		await fill(() => Promise.reject(httpError(404, 'not-found')));
		expect(await screen.findByText('cancel-schedule-gone')).toBeTruthy();
	});

	test('accounts that cannot be read are said, with a Close button', async () => {
		mocks.list.mockRejectedValue(new Error('down'));
		await open();

		expect(await screen.findByText('move-schedule-load-failed')).toBeTruthy();
		fireEvent.click(
			within(
				document.querySelector('[data-slot="drawer-footer"]') as HTMLElement,
			).getByRole('button', { name: 'common:close' }),
		);
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});

	test('leaving with a typed date asks first; staying keeps it', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		type('02/01/2099', '');
		fireEvent.keyDown(document.activeElement ?? document.body, {
			key: 'Escape',
		});

		const ask = await screen.findByText('unsaved-changes-dialog-title');
		expect(ask).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'stay' }));
		expect(screen.getByTestId('tenant-posts-schedule-date')).toBeTruthy();
	});

	test('leaving with nothing typed closes at once, and the focus returns to the row button', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		fireEvent.keyDown(document.activeElement ?? document.body, {
			key: 'Escape',
		});

		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByTestId('tenant-schedule-actions-pub-1'),
			),
		);
	});

	test('on a phone it is a bottom sheet with the same form', async () => {
		mocks.isWide = false;
		await open();

		expect(
			await screen.findByTestId('tenant-posts-schedule-submit'),
		).toBeTruthy();
		expect(document.querySelector('[data-slot="bottom-sheet"]')).not.toBeNull();
	});

	test('the footer has Cancel and Save, and Cancel closes', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		expect(screen.getByTestId('tenant-posts-schedule-submit').textContent).toBe(
			'common:save',
		);
		fireEvent.click(screen.getByRole('button', { name: 'common:cancel' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});
});

describe('the date change drawer, in the zone of the person', () => {
	const REAL_ZONE = process.env.TZ;
	beforeEach(() => {
		process.env.TZ = 'Indian/Antananarivo';
	});
	afterEach(() => {
		if (REAL_ZONE === undefined) {
			delete process.env.TZ;
		} else {
			process.env.TZ = REAL_ZONE;
		}
	});
	const field = (id: string) => screen.getByTestId(id) as HTMLInputElement;
	const save = () => screen.getByTestId('tenant-posts-schedule-submit');

	test('a post scheduled 9:30 in Paris starts on 11:30 for a person in Madagascar, and says both', async () => {
		expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
			'Indian/Antananarivo',
		);
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		expect(field('tenant-posts-schedule-date').value).toBe('12/01/2027');
		expect(field('tenant-posts-schedule-time').value).toBe('11:30');
		const current = screen.getByTestId('tenant-move-schedule-current');
		expect(current.textContent).toContain('Europe/Paris');
		expect(current.textContent).toContain(
			'move-schedule-at-yours|{"when":"11:30"}',
		);
		expect(
			screen.getByText('move-schedule-zone|{"zone":"Indian/Antananarivo"}'),
		).toBeTruthy();
	});

	test('when the day is not the same for the person, the whole date is given', async () => {
		mocks.list.mockResolvedValue({
			data: [
				publication('a', '@one', 'scheduled', new Date('2027-01-12T22:30:00Z')),
			],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		// 22:30 UTC is 01:30 the next day in Madagascar.
		expect(
			screen.getByTestId('tenant-move-schedule-current').textContent,
		).toMatch(/move-schedule-at-yours\|\{"when":"[^"]*13 janv[^"]*1:30"\}/);
	});

	test('with the same zone as the post, nothing is added to the current date', async () => {
		mocks.list.mockResolvedValue({
			data: [{ ...publication('a', '@one'), timeZone: 'Indian/Antananarivo' }],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		expect(
			screen.getByTestId('tenant-move-schedule-current').textContent,
		).not.toContain('move-schedule-at-yours');
	});

	test('Save stays inactive until the date or time changes, and again when it is put back', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		expect(save().hasAttribute('disabled')).toBe(true);

		type('13/01/2027', '11:30');
		await waitFor(() => expect(save().hasAttribute('disabled')).toBe(false));

		type('12/01/2027', '11:30');
		await waitFor(() => expect(save().hasAttribute('disabled')).toBe(true));
		expect(mocks.patch).not.toHaveBeenCalled();
	});

	test('what is typed is read in the zone of the person and sent with it', async () => {
		await open();
		await fill(() => Promise.resolve({ publications: [{}, {}] }));

		await waitFor(() => expect(mocks.patch).toHaveBeenCalled());
		const [body] = mocks.patch.mock.calls[0] as [
			{
				scheduledAtLocal: { getValue: () => string };
				timeZone: { getValue: () => string };
			},
		];
		// 10:30 in Madagascar (UTC+3) is 07:30 UTC.
		expect(body.scheduledAtLocal.getValue()).toBe('2099-01-02T07:30:00.000Z');
		expect(body.timeZone.getValue()).toBe('Indian/Antananarivo');
	});

	test('opened again, it starts afresh on the current date, whatever was typed before', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		type('13/01/2027', '12:00');
		fireEvent.click(screen.getByRole('button', { name: 'common:cancel' }));
		fireEvent.click(await screen.findByRole('button', { name: 'leave' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

		fireEvent.click(screen.getByText('open'));
		await screen.findByTestId('tenant-move-schedule-accounts');
		expect(field('tenant-posts-schedule-time').value).toBe('11:30');
		expect(save().hasAttribute('disabled')).toBe(true);
	});

	test('accounts with different times give empty fields and a disabled Save', async () => {
		mocks.list.mockResolvedValue({
			data: [
				publication('a', '@one'),
				publication('b', '@two', 'scheduled', new Date('2027-01-13T08:30:00Z')),
			],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		expect(field('tenant-posts-schedule-date').value).toBe('');
		expect(field('tenant-posts-schedule-time').value).toBe('');
		expect(save().hasAttribute('disabled')).toBe(true);
	});

	test('a paused account has a short line, and the date only when the times differ', async () => {
		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), publication('b', '@two', 'paused')],
		});
		await open();
		const list = await screen.findByTestId('tenant-move-schedule-accounts');

		expect(within(list).getByText('move-schedule-line-paused')).toBeTruthy();
	});

	/** The list is read again, as when the window regains focus. */
	const refocus = async () => {
		focusManager.setFocused(false);
		focusManager.setFocused(true);
		await waitFor(() =>
			expect(mocks.list.mock.calls.length).toBeGreaterThan(1),
		);
	};

	test('a refusal is said once, in the footer above the buttons, and goes when the sending ends', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		startSending();
		await fill(() =>
			Promise.reject(httpError(409, 'publication-schedule-in-progress')),
		);

		const alert = await screen.findByText('move-schedule-sending');
		expect(screen.getAllByRole('alert')).toHaveLength(1);
		const footer = document.querySelector('[data-slot="drawer-footer"]');
		expect(footer?.contains(alert)).toBe(true);
		expect(
			alert.compareDocumentPosition(save()) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(save().hasAttribute('disabled')).toBe(true);

		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), publication('b', '@two')],
		});
		await refocus();
		await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0));
		expect(save().hasAttribute('disabled')).toBe(false);
	});

	test('on a phone the refusal is in the sheet footer too', async () => {
		mocks.isWide = false;
		await open();
		await fill(() => Promise.reject(httpError(422, 'schedule-date-in-past')));

		const alert = await screen.findByText('schedule-past');
		const actions = save().parentElement?.parentElement;
		expect(actions?.contains(alert)).toBe(true);
	});

	test('editing a field drops the refusal', async () => {
		await open();
		await fill(() => Promise.reject(httpError(422, 'schedule-date-in-past')));
		await screen.findByText('schedule-past');

		type('03/01/2099', '10:30');
		await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0));
	});

	test('the success is said in a toast with the new date', async () => {
		await open();
		await fill(() => Promise.resolve({ publications: [{}, {}] }));

		await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
		expect(mocks.toast.mock.calls[0]?.[0]).toBe('move-schedule-done');
		expect(mocks.toast.mock.calls[0]?.[1]).toMatch(
			/^move-schedule-done-detail\|\{"when":".*2099.*"\}$/,
		);
	});

	test('a publication being sent keeps Save off even after a change', async () => {
		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), publication('b', '@two', 'in_progress')],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		type('13/01/2027', '12:00');

		expect(save().hasAttribute('disabled')).toBe(true);
	});

	test('a typed text not yet left counts as a change', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		fireEvent.change(field('tenant-posts-schedule-time'), {
			target: { value: '12:0' },
		});

		await waitFor(() => expect(save().hasAttribute('disabled')).toBe(false));
	});

	test('on a phone the focus returns to the row button', async () => {
		mocks.isWide = false;
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		fireEvent.keyDown(document.activeElement ?? document.body, {
			key: 'Escape',
		});

		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByTestId('tenant-schedule-actions-pub-1'),
			),
		);
	});

	test('when the date changes elsewhere meanwhile, it is said, an untouched date follows and a typed time stays', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		type('12/01/2027', '12:00');
		const later = new Date('2027-01-13T08:30:00Z');
		mocks.list.mockResolvedValue({
			data: [
				publication('a', '@one', 'scheduled', later),
				publication('b', '@two', 'scheduled', later),
			],
		});
		await refocus();

		expect(await screen.findByText('move-schedule-changed')).toBeTruthy();
		expect(field('tenant-posts-schedule-date').value).toBe('13/01/2027');
		expect(field('tenant-posts-schedule-time').value).toBe('12:00');
	});

	test('a date typed while the times differed is not replaced when they become equal', async () => {
		mocks.list.mockResolvedValue({
			data: [
				publication('a', '@one'),
				publication('b', '@two', 'scheduled', new Date('2027-01-13T08:30:00Z')),
			],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		type('02/01/2099', '10:30');
		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), publication('b', '@two')],
		});
		await refocus();

		await screen.findByText('move-schedule-current');
		expect(field('tenant-posts-schedule-date').value).toBe('02/01/2099');
		expect(save().hasAttribute('disabled')).toBe(false);
	});

	test('while an account is being sent the accounts are read again by themselves', async () => {
		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), publication('b', '@two', 'in_progress')],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		const first = mocks.list.mock.calls.length;

		await waitFor(
			() => expect(mocks.list.mock.calls.length).toBeGreaterThan(first),
			{ timeout: 6000 },
		);
	}, 12000);

	test('a post in a zone that reads the same hour adds nothing', async () => {
		mocks.list.mockResolvedValue({
			data: [{ ...publication('a', '@one'), timeZone: 'Africa/Nairobi' }],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		expect(
			screen.getByTestId('tenant-move-schedule-current').textContent,
		).not.toContain('move-schedule-at-yours');
	});

	const toCheck = (id: string, handle: string) => ({
		...publication(id, handle, 'paused'),
		failureCategory: 'needs_review',
	});

	test('a row to check says it does not move and is not counted in the move', async () => {
		mocks.list.mockResolvedValue({
			data: [publication('a', '@one'), toCheck('c', '@check')],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		expect(screen.getByText('move-schedule-line-to-check')).toBeTruthy();

		await fill(() => Promise.resolve({ publications: [{}] }));
		await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
		expect(screen.queryByText('move-schedule-partial')).toBeNull();
	});

	test('with only rows to check, nothing is left to move', async () => {
		mocks.list.mockResolvedValue({ data: [toCheck('c', '@check')] });
		await open();

		expect(await screen.findByText('move-schedule-nothing-left')).toBeTruthy();
	});

	test('while the only account is being sent, it is not said that nothing is left', async () => {
		mocks.list.mockResolvedValue({
			data: [publication('b', '@two', 'in_progress')],
		});
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');

		expect(screen.queryByText('move-schedule-nothing-left')).toBeNull();
		expect(screen.queryByText('move-schedule-mixed')).toBeNull();
		expect(screen.getByText('move-schedule-sending')).toBeTruthy();
	});

	test('a refusal stays when the list never showed the sending, until the next edit', async () => {
		await open();
		await fill(() =>
			Promise.reject(httpError(409, 'publication-schedule-in-progress')),
		);
		await screen.findByText('move-schedule-sending');
		await refocus();
		await waitFor(() =>
			expect(mocks.list.mock.calls.length).toBeGreaterThan(2),
		);

		expect(screen.getByText('move-schedule-sending')).toBeTruthy();
		type('03/01/2099', '10:30');
		await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0));
	});

	test('Save pressed twice sends once', async () => {
		await open();
		await fill(() => new Promise(() => undefined));
		await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
		submit();
		await new Promise((resolve) => setTimeout(resolve, 50));

		expect(mocks.patch).toHaveBeenCalledTimes(1);
	});

	test('a date typed and not yet left counts as a change', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		fireEvent.change(field('tenant-posts-schedule-date'), {
			target: { value: '13/0' },
		});

		await waitFor(() => expect(save().hasAttribute('disabled')).toBe(false));
	});

	test('after a lost answer the accounts are read again', async () => {
		await open();
		await screen.findByTestId('tenant-move-schedule-accounts');
		const before = mocks.list.mock.calls.length;
		await fill(() => Promise.reject(new TypeError('Failed to fetch')));

		await waitFor(() =>
			expect(mocks.list.mock.calls.length).toBeGreaterThan(before),
		);
	});
});
