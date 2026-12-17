/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { AnnouncementBar } from './announcement-bar';

const BAR = 'marketing-announcement-bar';

beforeEach(() => {
	window.localStorage.clear();
});
afterEach(cleanup);

describe('AnnouncementBar dismissal', () => {
	test('shows the bar when nothing was dismissed', () => {
		render(<AnnouncementBar id="a" messageKey="k" />);

		expect(screen.getByTestId(BAR)).toBeTruthy();
	});

	test('dismissing hides the bar and stays hidden on the next mount', () => {
		const first = render(<AnnouncementBar id="a" messageKey="k" />);

		fireEvent.click(screen.getByTestId('marketing-announcement-dismiss'));
		expect(screen.queryByTestId(BAR)).toBeNull();

		first.unmount();
		render(<AnnouncementBar id="a" messageKey="k" />);
		expect(screen.queryByTestId(BAR)).toBeNull();
	});

	test('a new announcement id re-shows the bar after a dismissal', () => {
		const { rerender } = render(<AnnouncementBar id="a" messageKey="k" />);
		fireEvent.click(screen.getByTestId('marketing-announcement-dismiss'));

		rerender(<AnnouncementBar id="b" messageKey="k" />);

		expect(screen.getByTestId(BAR)).toBeTruthy();
	});
});
