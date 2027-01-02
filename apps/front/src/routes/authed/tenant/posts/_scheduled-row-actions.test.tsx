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
});

const item = (name: string) =>
	screen.getByRole('menuitem', { name: `posts:${name}` });
const reasonOf = (name: string) => {
	const id = item(name).getAttribute('aria-describedby');
	return id === null ? null : document.getElementById(id)?.textContent;
};

describe('the entry of a scheduled row', () => {
	test.each([
		['scheduled', null],
		['in_progress', 'sending'],
		['paused', 'paused'],
		['published', 'published'],
		['failed', 'failed'],
	])('a %s row: cancel says %s', (status, cancelReason) => {
		render(<ScheduledRowActions row={row({ status })} handlers={handlers()} />);
		openMenu();
		const expected = (reason: string | null) =>
			reason === null ? null : `posts:cancel-schedule-reason-${reason}`;

		expect(reasonOf('cancel-schedule') ?? null).toBe(expected(cancelReason));
		expect(item('cancel-schedule').getAttribute('aria-disabled')).toBe(
			cancelReason === null ? null : 'true',
		);
	});

	test('the entry calls its handler with the row', () => {
		const given = handlers();
		const given_row = row();
		render(<ScheduledRowActions row={given_row} handlers={given} />);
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
		fireEvent.click(item('cancel-schedule'));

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

	test('on a phone the entry is in a bottom sheet, and takes the sheet away', () => {
		env.isWide = false;
		const given = handlers();
		render(<ScheduledRowActions row={row()} handlers={given} />);
		openMenu();
		fireEvent.click(
			screen.getByRole('button', { name: /posts:cancel-schedule$/ }),
		);
		expect(given.cancel).toHaveBeenCalledTimes(1);
	});
});
