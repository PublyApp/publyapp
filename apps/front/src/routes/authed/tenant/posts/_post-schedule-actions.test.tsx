/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import { PostScheduleActions } from './_post-schedule-actions';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
afterEach(cleanup);

const rows = (...statuses: string[]) =>
	statuses.map(
		(status, index) =>
			({
				id: `pub-${index}`,
				status,
				superseded: false,
			}) as ScheduledPublicationRow,
	);
const handlers = () => ({
	cancel: vi.fn<() => void>(),
	move: vi.fn<() => void>(),
});
const button = (name: 'move' | 'cancel') =>
	screen.getByTestId(`tenant-schedule-actions-post-${name}`);

describe('the two actions on the post page', () => {
	test('a scheduled post offers both, each with the post and a focus target', () => {
		const given = handlers();
		render(
			<PostScheduleActions
				postId="post-1"
				rows={rows('scheduled', 'scheduled')}
				handlers={given}
			/>,
		);
		fireEvent.click(button('move'));
		fireEvent.click(button('cancel'));

		expect(given.move).toHaveBeenCalledWith({
			id: 'post-move',
			postId: 'post-1',
		});
		expect(given.cancel).toHaveBeenCalledWith({
			id: 'post-cancel',
			postId: 'post-1',
		});
	});

	test('a publication being sent stops the date change, not the cancel', () => {
		render(
			<PostScheduleActions
				postId="post-1"
				rows={rows('scheduled', 'in_progress')}
				handlers={handlers()}
			/>,
		);

		expect(button('move').hasAttribute('disabled')).toBe(true);
		expect(
			screen.getByText('posts:cancel-schedule-reason-sending'),
		).toBeTruthy();
		expect(button('cancel').hasAttribute('disabled')).toBe(false);
	});

	test('paused accounts can be moved but not cancelled, and it says why', () => {
		render(
			<PostScheduleActions
				postId="post-1"
				rows={rows('paused', 'paused')}
				handlers={handlers()}
			/>,
		);

		expect(button('move').hasAttribute('disabled')).toBe(false);
		expect(button('cancel').hasAttribute('disabled')).toBe(true);
		expect(
			screen.getByText('posts:cancel-schedule-reason-paused'),
		).toBeTruthy();
	});

	test('with only rows to check, the date change is greyed and says they do not move', () => {
		render(
			<PostScheduleActions
				postId="post-1"
				rows={rows('paused', 'paused').map((row) => ({
					...row,
					failureCategory: 'needs_review',
				}))}
				handlers={handlers()}
			/>,
		);

		expect(button('move').hasAttribute('disabled')).toBe(true);
		expect(
			screen.getByText('posts:move-schedule-reason-to-check'),
		).toBeTruthy();
		expect(button('cancel').hasAttribute('disabled')).toBe(true);
	});

	test('one row to check next to a scheduled one leaves the date change on', () => {
		render(
			<PostScheduleActions
				postId="post-1"
				rows={[
					...rows('scheduled'),
					...rows('paused').map((row) => ({
						...row,
						id: 'pub-check',
						failureCategory: 'needs_review',
					})),
				]}
				handlers={handlers()}
			/>,
		);

		expect(button('move').hasAttribute('disabled')).toBe(false);
	});

	test.each([['published'], ['failed']])(
		'a post with only %s accounts offers nothing',
		(status) => {
			render(
				<PostScheduleActions
					postId="post-1"
					rows={rows(status, status)}
					handlers={handlers()}
				/>,
			);

			expect(screen.queryByTestId('tenant-posts-schedule-actions')).toBeNull();
		},
	);
});
