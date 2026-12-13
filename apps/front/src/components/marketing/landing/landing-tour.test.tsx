/** @vitest-environment jsdom */
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { LandingTour } from './landing-tour';

vi.mock('@tanstack/react-router', () => ({
	Link: ({ children, to }: { children?: ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
}));

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const ringOf = (container: HTMLElement) =>
	container.querySelector('[data-active-tab]');

describe('LandingTour ring pulse', () => {
	test('pulses after a tab change, then settles', () => {
		const { container } = render(<LandingTour />);
		expect(ringOf(container)?.className).not.toContain(
			'publy-landing-ring-strong',
		);

		const tabs = screen.getAllByRole('tab');
		fireEvent.click(tabs[1] as HTMLElement);
		expect(ringOf(container)?.className).toContain('publy-landing-ring-strong');

		act(() => {
			vi.advanceTimersByTime(240);
		});
		expect(ringOf(container)?.className).not.toContain(
			'publy-landing-ring-strong',
		);
	});
});
