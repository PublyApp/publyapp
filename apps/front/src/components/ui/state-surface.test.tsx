/**
 * @vitest-environment jsdom
 */
import { IconSearchOff } from '@tabler/icons-react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import {
	ErrorStateSurface,
	NoMatchStateSurface,
	StateSurface,
} from './state-surface';

afterEach(cleanup);

describe('state-surface', () => {
	test('an empty surface is a polite status with its title and text', () => {
		render(
			<StateSurface
				title="No records yet"
				description="Add one to continue."
				testId="surface"
			/>,
		);
		expect(screen.getByText('No records yet')).toBeTruthy();
		expect(screen.getByText('Add one to continue.')).toBeTruthy();
		expect(screen.getByTestId('surface').getAttribute('role')).toBe('status');
	});

	test('the title stays a plain block, not a heading, at inline scale', () => {
		render(<StateSurface title="Nothing yet" testId="surface" />);
		expect(screen.queryByRole('heading')).toBeNull();
	});

	test('an error surface is an assertive alert (#2291)', () => {
		render(
			<ErrorStateSurface
				title="List unavailable"
				description="Unable to load."
				testId="error-surface"
			/>,
		);
		const surface = screen.getByTestId('error-surface');
		expect(surface.getAttribute('role')).toBe('alert');
		expect(surface.getAttribute('aria-live')).toBe('assertive');
	});

	test('a self-healing status is announced politely', () => {
		render(
			<ErrorStateSurface title="Offline" role="status" testId="offline" />,
		);
		expect(screen.getByTestId('offline').getAttribute('aria-live')).toBe(
			'polite',
		);
	});

	test('page scale renders the title as a focusable h1', () => {
		render(<ErrorStateSurface scale="page" title="Page not found" />);
		const heading = screen.getByRole('heading', { level: 1 });
		expect(heading.textContent).toBe('Page not found');
		expect(heading.getAttribute('tabindex')).toBe('-1');
	});

	test('icon overrides reach the pictogram and the decorative block is hidden', () => {
		render(
			<>
				<ErrorStateSurface
					icon={IconSearchOff}
					title="Custom error"
					testId="error"
				/>
				<NoMatchStateSurface title="No matches" testId="nomatch" />
			</>,
		);
		const error = screen.getByTestId('error');
		expect(error.querySelector('svg.tabler-icon-search-off')).toBeTruthy();
		expect(error.querySelector('[aria-hidden="true"]')).not.toBeNull();
		expect(
			screen.getByTestId('nomatch').querySelector('svg.tabler-icon-search-off'),
		).toBeTruthy();
	});
});
