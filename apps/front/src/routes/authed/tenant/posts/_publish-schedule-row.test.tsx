/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	test,
	vi,
} from 'vitest';

const lang = vi.hoisted(() => ({ current: 'fr' }));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { resolvedLanguage: lang.current, language: lang.current },
	}),
}));

import {
	PublishScheduleRow,
	ScheduleFields,
	useScheduleEntry,
} from './_publish-schedule-row';

const originalTz = process.env.TZ;

beforeAll(() => {
	process.env.TZ = 'UTC';
});

afterAll(() => {
	if (originalTz === undefined) {
		delete process.env.TZ;
	} else {
		process.env.TZ = originalTz;
	}
});

afterEach(() => {
	cleanup();
	lang.current = 'fr';
});

const scheduledDate = (onSchedule: ReturnType<typeof vi.fn>): Date => {
	const [first] = onSchedule.mock.calls[0] ?? [];
	return first as Date;
};

describe('PublishScheduleRow (#2410)', () => {
	test('shows the French date placeholder, not the browser mm/dd/yyyy', () => {
		render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);

		const date = screen.getByTestId('tenant-posts-schedule-date');
		expect(date.getAttribute('placeholder')).toBe('jj/mm/aaaa');
		expect(date.getAttribute('type')).toBe('text');
		const time = screen.getByTestId('tenant-posts-schedule-time');
		expect(time.getAttribute('placeholder')).toBe('hh:mm');
		expect(time.getAttribute('type')).toBe('text');
	});

	test('reads a French date and the time into one instant', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		const date = screen.getByTestId('tenant-posts-schedule-date');
		fireEvent.change(date, { target: { value: '02/01/2099' } });
		fireEvent.blur(date);
		const time = screen.getByTestId('tenant-posts-schedule-time');
		fireEvent.change(time, { target: { value: '10:30' } });
		fireEvent.blur(time);
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).toHaveBeenCalledTimes(1);
		const at = onSchedule.mock.calls[0]?.[0] as Date;
		// Pinned instant: 10:30 on the wall clock of the test zone (UTC).
		expect(at.toISOString()).toBe('2099-01-02T10:30:00.000Z');
	});

	test('an invalid date edit blocks Schedule instead of reusing the previous valid date', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		const date = screen.getByTestId('tenant-posts-schedule-date');
		const submit = screen.getByTestId(
			'tenant-posts-schedule-submit',
		) as HTMLButtonElement;
		fireEvent.change(date, { target: { value: '02/01/2099' } });
		fireEvent.blur(date);
		const time = screen.getByTestId('tenant-posts-schedule-time');
		fireEvent.change(time, { target: { value: '10:30' } });
		fireEvent.blur(time);
		expect(submit.disabled).toBe(false);

		fireEvent.change(date, { target: { value: '31/02/2099' } });
		fireEvent.blur(date);

		expect(screen.getByRole('alert')).toBeTruthy();
		fireEvent.click(submit);
		expect(onSchedule).not.toHaveBeenCalled();

		fireEvent.change(date, { target: { value: '03/01/2099' } });
		fireEvent.blur(date);
		expect(submit.disabled).toBe(false);
	});

	const fill = (testId: string, text: string) => {
		const field = screen.getByTestId(testId);
		fireEvent.change(field, { target: { value: text } });
		fireEvent.blur(field);
	};

	test('shows the time in 24 h in French, whatever 12 h convention was typed', () => {
		render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);

		fill('tenant-posts-schedule-time', '10:30 pm');

		expect(
			(screen.getByTestId('tenant-posts-schedule-time') as HTMLInputElement)
				.value,
		).toBe('22:30');
	});

	test('an invalid time blocks Schedule and shows one message under the fields', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fill('tenant-posts-schedule-date', '02/01/2099');
		fill('tenant-posts-schedule-time', '10:30');
		const submit = screen.getByTestId(
			'tenant-posts-schedule-submit',
		) as HTMLButtonElement;
		expect(submit.disabled).toBe(false);

		fill('tenant-posts-schedule-time', '25:99');

		const alerts = screen.getAllByRole('alert');
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.textContent).toContain('posts:schedule-time-invalid');
		const timeField = screen.getByTestId('tenant-posts-schedule-time');
		expect(timeField.getAttribute('aria-invalid')).toBe('true');
		expect(timeField.getAttribute('aria-describedby')).toBe(alerts[0]?.id);
		fireEvent.click(submit);
		expect(onSchedule).not.toHaveBeenCalled();
	});

	test('both fields invalid: both point at the one rendered message', () => {
		render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);

		fill('tenant-posts-schedule-date', '31/02/2099');
		fill('tenant-posts-schedule-time', '25:99');

		const alert = screen.getByRole('alert');
		expect(alert.textContent).toContain('posts:schedule-both-invalid');
		for (const id of ['date', 'time']) {
			const field = screen.getByTestId(`tenant-posts-schedule-${id}`);
			expect(field.getAttribute('aria-describedby')).toBe(alert.id);
			expect(field.getAttribute('aria-errormessage')).toBe(alert.id);
			expect(document.getElementById(alert.id)).toBe(alert);
		}
	});

	test('typing a valid time then clicking Schedule works without a prior blur', async () => {
		const user = userEvent.setup();
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fill('tenant-posts-schedule-date', '02/01/2099');
		await user.type(screen.getByTestId('tenant-posts-schedule-time'), '10:30');
		await user.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).toHaveBeenCalledTimes(1);
		expect(scheduledDate(onSchedule).toISOString()).toBe(
			'2099-01-02T10:30:00.000Z',
		);
	});

	test('typing an invalid time then clicking Schedule shows the error and sends nothing', async () => {
		const user = userEvent.setup();
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fill('tenant-posts-schedule-date', '02/01/2099');
		await user.type(screen.getByTestId('tenant-posts-schedule-time'), '25:99');
		await user.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).not.toHaveBeenCalled();
		expect(screen.getByRole('alert').textContent).toContain(
			'posts:schedule-time-invalid',
		);
	});

	test('English: 10:30 PM is shown as typed and stored as 22:30', () => {
		lang.current = 'en';
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		const time = screen.getByTestId('tenant-posts-schedule-time');
		expect(time.getAttribute('placeholder')).toBe('hh:mm AM');
		expect(time.getAttribute('inputmode')).toBe('text');
		fill('tenant-posts-schedule-date', '01/02/2099');
		fill('tenant-posts-schedule-time', '10:30 PM');
		expect((time as HTMLInputElement).value).toBe('10:30 PM');
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(scheduledDate(onSchedule).toISOString()).toBe(
			'2099-01-02T22:30:00.000Z',
		);
	});

	test('French keeps the numeric keypad', () => {
		render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);
		expect(
			screen
				.getByTestId('tenant-posts-schedule-time')
				.getAttribute('inputmode'),
		).toBe('numeric');
	});

	test('clicking Schedule with only a date shows the incomplete message, never a silent no-op', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fill('tenant-posts-schedule-date', '02/01/2099');
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).not.toHaveBeenCalled();
		expect(screen.getByRole('alert').textContent).toContain(
			'posts:schedule-incomplete',
		);
	});

	test('clicking Schedule with only an uncommitted time also asks for both', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fireEvent.change(screen.getByTestId('tenant-posts-schedule-time'), {
			target: { value: '10:30' },
		});
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).not.toHaveBeenCalled();
		expect(screen.getByRole('alert').textContent).toContain(
			'posts:schedule-incomplete',
		);
	});

	test('retyping a committed time and clicking without a blur schedules what the field shows', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fill('tenant-posts-schedule-date', '02/01/2099');
		fill('tenant-posts-schedule-time', '10:30');
		fireEvent.change(screen.getByTestId('tenant-posts-schedule-time'), {
			target: { value: '11:30' },
		});
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).toHaveBeenCalledTimes(1);
		expect(scheduledDate(onSchedule).toISOString()).toBe(
			'2099-01-02T11:30:00.000Z',
		);
	});

	test('an invalid retype without a blur is refused, not replaced by the old committed time', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		render(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fill('tenant-posts-schedule-date', '02/01/2099');
		fill('tenant-posts-schedule-time', '10:30');
		fireEvent.change(screen.getByTestId('tenant-posts-schedule-time'), {
			target: { value: '25:99' },
		});
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).not.toHaveBeenCalled();
		const alert = screen.getByRole('alert');
		expect(alert.textContent).toContain('posts:schedule-time-invalid');
		const time = screen.getByTestId('tenant-posts-schedule-time');
		expect(time.getAttribute('aria-invalid')).toBe('true');
		expect(time.getAttribute('aria-describedby')).toBe(alert.id);
		expect(
			screen
				.getByTestId('tenant-posts-schedule-date')
				.getAttribute('aria-invalid'),
		).toBeNull();
	});

	test('a language round-trip drops the typed text, so Schedule cannot submit what the fields no longer show', () => {
		const onSchedule = vi.fn<(at: Date) => void>();
		const { rerender } = render(
			<PublishScheduleRow disabled={false} onSchedule={onSchedule} />,
		);
		lang.current = 'en';
		rerender(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		fireEvent.change(screen.getByTestId('tenant-posts-schedule-date'), {
			target: { value: '01/02/2099' },
		});
		fireEvent.change(screen.getByTestId('tenant-posts-schedule-time'), {
			target: { value: '10:30 AM' },
		});
		lang.current = 'fr';
		rerender(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);
		lang.current = 'en';
		rerender(<PublishScheduleRow disabled={false} onSchedule={onSchedule} />);

		expect(
			(screen.getByTestId('tenant-posts-schedule-date') as HTMLInputElement)
				.value,
		).toBe('');
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		expect(onSchedule).not.toHaveBeenCalled();
		expect(screen.getByRole('alert').textContent).toContain(
			'posts:schedule-incomplete',
		);
	});

	test('a language change clears the refused-entry marking and message', () => {
		const { rerender } = render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);
		fill('tenant-posts-schedule-time', '25:99');
		expect(screen.getByRole('alert')).toBeTruthy();

		lang.current = 'en';
		rerender(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);

		expect(screen.queryByRole('alert')).toBeNull();
		expect(
			screen
				.getByTestId('tenant-posts-schedule-time')
				.getAttribute('aria-invalid'),
		).toBeNull();
	});

	test('typing again clears the marking and message before the next commit', () => {
		render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);
		fill('tenant-posts-schedule-time', '25:99');
		const time = screen.getByTestId('tenant-posts-schedule-time');
		expect(time.getAttribute('aria-invalid')).toBe('true');

		fireEvent.change(time, { target: { value: '10:3' } });

		expect(time.getAttribute('aria-invalid')).toBeNull();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	test('a refusal does not come back on an empty field after fr → en → fr', () => {
		const ui = () => (
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>
		);
		const { rerender } = render(ui());
		fill('tenant-posts-schedule-time', '25:99');
		expect(screen.getByRole('alert')).toBeTruthy();

		lang.current = 'en';
		rerender(ui());
		lang.current = 'fr';
		rerender(ui());

		expect(screen.queryByRole('alert')).toBeNull();
		const time = screen.getByTestId('tenant-posts-schedule-time');
		expect(time.getAttribute('aria-invalid')).toBeNull();
		expect((time as HTMLInputElement).value).toBe('');
	});

	test('an unreadable date or time left in the field counts as entered', () => {
		const onEntryChange = vi.fn<(hasEntry: boolean) => void>();
		render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
				onEntryChange={onEntryChange}
			/>,
		);

		fill('tenant-posts-schedule-date', '31/02/20x');

		expect(onEntryChange).toHaveBeenLastCalledWith(true);

		fill('tenant-posts-schedule-date', '');

		expect(onEntryChange).toHaveBeenLastCalledWith(false);
	});
});

describe('the past-date message stays under the button', () => {
	test('button first, message after', async () => {
		render(
			<PublishScheduleRow
				disabled={false}
				onSchedule={vi.fn<(at: Date) => void>()}
			/>,
		);
		for (const [id, value] of [
			['tenant-posts-schedule-date', '02/01/2000'],
			['tenant-posts-schedule-time', '10:30'],
		] as const) {
			fireEvent.change(screen.getByTestId(id), { target: { value } });
			fireEvent.blur(screen.getByTestId(id));
		}
		fireEvent.click(screen.getByTestId('tenant-posts-schedule-submit'));

		const past = await screen.findByTestId('tenant-posts-schedule-past');
		const button = screen.getByTestId('tenant-posts-schedule-submit');
		expect(
			button.compareDocumentPosition(past) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});
});

const Harness = ({
	initial,
	onChange,
	onEdit,
}: {
	initial?: { date: string; time: string };
	onChange: (hasEntry: boolean) => void;
	onEdit?: () => void;
}) => {
	const { fields } = useScheduleEntry({
		initial,
		onEntryChange: onChange,
		onEdit,
	});
	return <ScheduleFields label="when" model={fields} />;
};
const field = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const typeInto = (id: string, value: string) => {
	fireEvent.change(field(id), { target: { value } });
	fireEvent.blur(field(id));
};

describe('the fields follow their starting value until something is typed', () => {
	const noop = vi.fn<(hasEntry: boolean) => void>();

	test('a value that arrives late fills empty fields', () => {
		const { rerender } = render(<Harness onChange={noop} />);
		rerender(
			<Harness
				initial={{ date: '2027-01-12', time: '09:30' }}
				onChange={noop}
			/>,
		);

		expect(field('tenant-posts-schedule-date').value).toBe('12/01/2027');
		expect(field('tenant-posts-schedule-time').value).toBe('09:30');
	});

	test('a value that changes moves untouched fields', () => {
		const { rerender } = render(
			<Harness
				initial={{ date: '2027-01-12', time: '09:30' }}
				onChange={noop}
			/>,
		);
		rerender(
			<Harness
				initial={{ date: '2027-01-13', time: '09:30' }}
				onChange={noop}
			/>,
		);

		expect(field('tenant-posts-schedule-date').value).toBe('13/01/2027');
	});

	test('what is typed is never replaced, late or changed starting value alike', () => {
		const { rerender } = render(<Harness onChange={noop} />);
		typeInto('tenant-posts-schedule-date', '02/01/2099');
		typeInto('tenant-posts-schedule-time', '10:30');
		rerender(
			<Harness
				initial={{ date: '2027-01-12', time: '09:30' }}
				onChange={noop}
			/>,
		);
		expect(field('tenant-posts-schedule-date').value).toBe('02/01/2099');

		rerender(
			<Harness
				initial={{ date: '2027-01-13', time: '09:30' }}
				onChange={noop}
			/>,
		);
		expect(field('tenant-posts-schedule-date').value).toBe('02/01/2099');
		expect(field('tenant-posts-schedule-time').value).toBe('10:30');
	});

	test('each field follows on its own: a typed time stays, the untouched date moves', () => {
		const { rerender } = render(
			<Harness
				initial={{ date: '2027-01-12', time: '09:30' }}
				onChange={noop}
			/>,
		);
		typeInto('tenant-posts-schedule-time', '10:30');
		rerender(
			<Harness
				initial={{ date: '2027-01-13', time: '09:30' }}
				onChange={noop}
			/>,
		);

		expect(field('tenant-posts-schedule-date').value).toBe('13/01/2027');
		expect(field('tenant-posts-schedule-time').value).toBe('10:30');
	});

	test('a time typed and not yet left is kept while the starting value moves', () => {
		const { rerender } = render(
			<Harness
				initial={{ date: '2027-01-12', time: '09:30' }}
				onChange={noop}
			/>,
		);
		fireEvent.change(field('tenant-posts-schedule-time'), {
			target: { value: '10:4' },
		});
		rerender(
			<Harness
				initial={{ date: '2027-01-13', time: '10:00' }}
				onChange={noop}
			/>,
		);

		expect(field('tenant-posts-schedule-time').value).toBe('10:4');
		expect(field('tenant-posts-schedule-date').value).toBe('13/01/2027');
	});

	test('a date typed and not yet left is kept while the starting value moves', () => {
		const { rerender } = render(
			<Harness
				initial={{ date: '2027-01-12', time: '09:30' }}
				onChange={noop}
			/>,
		);
		fireEvent.change(field('tenant-posts-schedule-date'), {
			target: { value: '14/0' },
		});
		rerender(
			<Harness
				initial={{ date: '2027-01-13', time: '09:30' }}
				onChange={noop}
			/>,
		);

		expect(field('tenant-posts-schedule-date').value).toBe('14/0');
	});
});

describe('onEdit', () => {
	test('is called when the person edits, not when the starting value moves', () => {
		const edit = vi.fn<() => void>();
		const noop = vi.fn<(hasEntry: boolean) => void>();
		const { rerender } = render(
			<Harness
				initial={{ date: '2027-01-12', time: '09:30' }}
				onChange={noop}
				onEdit={edit}
			/>,
		);
		rerender(
			<Harness
				initial={{ date: '2027-01-13', time: '09:30' }}
				onChange={noop}
				onEdit={edit}
			/>,
		);
		expect(edit).not.toHaveBeenCalled();

		fireEvent.change(field('tenant-posts-schedule-time'), {
			target: { value: '10:4' },
		});
		expect(edit).toHaveBeenCalled();
	});
});
