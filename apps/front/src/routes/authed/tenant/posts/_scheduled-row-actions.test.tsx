/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import { ScheduledRowActions } from './_scheduled-row-actions';

const env = vi.hoisted(() => ({ isWide: true }));

vi.mock('~/lib/hooks/use-media-query', () => ({
	useMediaQuery: () => env.isWide,
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { language: 'en' },
	}),
}));

beforeEach(() => {
	env.isWide = true;
});
afterEach(cleanup);

const row = (over: Partial<ScheduledPublicationRow> = {}) =>
	({
		id: 'pub-1',
		postId: 'post-1',
		postBodyPreview: 'Spring launch',
		accountDisplayHandle: '@studio',
		status: 'scheduled',
		superseded: false,
		scheduledAtUtc: new Date('2027-01-12T09:30:00Z'),
		timeZone: 'Europe/Paris',
		...over,
	}) as ScheduledPublicationRow;

const openMenu = () =>
	fireEvent.click(screen.getByTestId('tenant-schedule-actions-pub-1'));

const handlers = () => ({
	cancel: vi.fn<() => void>(),
	move: vi.fn<() => void>(),
});

const item = (name: string) =>
	screen.getByRole('menuitem', { name: `posts:${name}` });
const reasonOf = (name: string) => {
	const id = item(name).getAttribute('aria-describedby');
	return id === null ? null : document.getElementById(id)?.textContent;
};

describe('the two entries of a scheduled row', () => {
	test.each([
		['scheduled', null, null],
		['in_progress', 'sending', 'sending'],
		['paused', null, 'paused'],
		['published', 'published', 'published'],
		['failed', 'failed', 'failed'],
	])(
		'a %s row: move says %s, cancel says %s',
		(status, moveReason, cancelReason) => {
			render(
				<ScheduledRowActions row={row({ status })} handlers={handlers()} />,
			);
			openMenu();
			const expected = (reason: string | null) =>
				reason === null ? null : `posts:cancel-schedule-reason-${reason}`;

			expect(reasonOf('move-schedule') ?? null).toBe(expected(moveReason));
			expect(reasonOf('cancel-schedule') ?? null).toBe(expected(cancelReason));
			expect(item('move-schedule').getAttribute('aria-disabled')).toBe(
				moveReason === null ? null : 'true',
			);
			expect(item('cancel-schedule').getAttribute('aria-disabled')).toBe(
				cancelReason === null ? null : 'true',
			);
		},
	);

	test('a paused row to check does not move: its move entry is greyed with that reason', () => {
		render(
			<ScheduledRowActions
				row={row({ status: 'paused', failureCategory: 'needs_review' })}
				handlers={handlers()}
			/>,
		);
		openMenu();

		expect(reasonOf('move-schedule')).toBe(
			'posts:move-schedule-reason-to-check',
		);
		expect(item('move-schedule').getAttribute('aria-disabled')).toBe('true');
	});

	test('each entry calls its own handler with the row', () => {
		const given = handlers();
		const given_row = row();
		render(<ScheduledRowActions row={given_row} handlers={given} />);
		openMenu();
		fireEvent.click(item('move-schedule'));
		expect(given.move).toHaveBeenCalledWith(given_row);
		expect(given.cancel).not.toHaveBeenCalled();

		openMenu();
		fireEvent.click(item('cancel-schedule'));
		expect(given.cancel).toHaveBeenCalledWith(given_row);
	});

	test('a greyed entry does nothing', () => {
		const given = handlers();
		render(
			<ScheduledRowActions
				row={row({ status: 'in_progress' })}
				handlers={given}
			/>,
		);
		openMenu();
		fireEvent.click(item('move-schedule'));
		fireEvent.click(item('cancel-schedule'));

		expect(given.move).not.toHaveBeenCalled();
		expect(given.cancel).not.toHaveBeenCalled();
	});

	test('a replaced row or one without a post has no button', () => {
		const { rerender } = render(
			<ScheduledRowActions
				row={row({ superseded: true })}
				handlers={handlers()}
			/>,
		);
		expect(screen.queryByTestId('tenant-schedule-actions-pub-1')).toBeNull();

		rerender(
			<ScheduledRowActions row={row({ postId: null })} handlers={handlers()} />,
		);
		expect(screen.queryByTestId('tenant-schedule-actions-pub-1')).toBeNull();
	});

	test('on a phone both entries are in a bottom sheet, and each takes the sheet away', () => {
		env.isWide = false;
		const given = handlers();
		render(<ScheduledRowActions row={row()} handlers={given} />);
		openMenu();
		fireEvent.click(
			screen.getByRole('button', { name: /posts:move-schedule$/ }),
		);

		expect(given.move).toHaveBeenCalledTimes(1);
		expect(
			screen.queryByRole('button', { name: /posts:move-schedule$/ }),
		).toBeNull();

		openMenu();
		fireEvent.click(
			screen.getByRole('button', { name: /posts:cancel-schedule$/ }),
		);
		expect(given.cancel).toHaveBeenCalledTimes(1);
	});
});
