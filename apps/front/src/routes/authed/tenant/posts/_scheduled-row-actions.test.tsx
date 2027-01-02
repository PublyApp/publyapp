/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import {
	cancelBlockedReasonKey,
	ScheduledRowActions,
} from './_scheduled-row-actions';

const env = vi.hoisted(() => ({ mayPublish: true, isWide: true }));

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({
		status: 'ready',
		can: (key: string) => env.mayPublish && key === 'tenant.posts.publish',
	}),
}));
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
	env.mayPublish = true;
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

describe('cancel entry of a scheduled row', () => {
	test.each([
		['scheduled', null],
		['in_progress', 'posts:cancel-schedule-reason-sending'],
		['paused', 'posts:cancel-schedule-reason-paused'],
		['published', 'posts:cancel-schedule-reason-published'],
		['failed', 'posts:cancel-schedule-reason-failed'],
	])('the reason of a %s row is %s', (status, reason) => {
		expect(cancelBlockedReasonKey(status)).toBe(reason);
	});

	test('a scheduled row cancels the post', () => {
		const onCancel = vi.fn<() => void>();
		render(<ScheduledRowActions row={row()} onCancel={onCancel} />);
		openMenu();
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'posts:cancel-schedule' }),
		);

		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	test('a row being sent shows the entry greyed with its reason, and does nothing', () => {
		const onCancel = vi.fn<() => void>();
		render(
			<ScheduledRowActions
				row={row({ status: 'in_progress' })}
				onCancel={onCancel}
			/>,
		);
		openMenu();
		const item = screen.getByRole('menuitem', {
			name: /posts:cancel-schedule-reason-sending/,
		});
		fireEvent.click(item);

		expect(item.getAttribute('aria-disabled')).toBe('true');
		expect(onCancel).not.toHaveBeenCalled();
	});

	test('without the right to publish there is no button at all', () => {
		env.mayPublish = false;
		render(<ScheduledRowActions row={row()} onCancel={vi.fn<() => void>()} />);

		expect(screen.queryByTestId('tenant-schedule-actions-pub-1')).toBeNull();
	});

	test('a replaced row or one without a post has no button', () => {
		const { rerender } = render(
			<ScheduledRowActions
				row={row({ superseded: true })}
				onCancel={vi.fn<() => void>()}
			/>,
		);
		expect(screen.queryByTestId('tenant-schedule-actions-pub-1')).toBeNull();

		rerender(
			<ScheduledRowActions
				row={row({ postId: null })}
				onCancel={vi.fn<() => void>()}
			/>,
		);
		expect(screen.queryByTestId('tenant-schedule-actions-pub-1')).toBeNull();
	});

	test('on a phone the entry is in a bottom sheet, and takes the sheet away', () => {
		env.isWide = false;
		const onCancel = vi.fn<() => void>();
		render(<ScheduledRowActions row={row()} onCancel={onCancel} />);
		openMenu();
		fireEvent.click(
			screen.getByRole('button', { name: /posts:cancel-schedule$/ }),
		);

		expect(onCancel).toHaveBeenCalledTimes(1);
		expect(
			screen.queryByRole('button', { name: /posts:cancel-schedule$/ }),
		).toBeNull();
	});
});
