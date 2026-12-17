/**
 * @vitest-environment jsdom
 */
import { IconSearchOff } from '@tabler/icons-react';
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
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

	test('inline error blocks never shrink inside a bounded flex column (#2315)', () => {
		render(<ErrorStateSurface title="Boom" testId="boom" />);
		const wrapper = screen.getByTestId('boom').parentElement;
		expect(wrapper?.className).toContain('shrink-0');
		expect(wrapper?.className).toContain('min-h-60');
	});

	test('inline vertical padding is applied to the block that carries the test id', () => {
		render(<ErrorStateSurface title="Boom" testId="boom" />);
		expect(screen.getByTestId('boom').parentElement?.className).toContain(
			'*:py-12',
		);
	});

	test('page scale has no minimum height of its own: the caller owns the room', () => {
		render(<ErrorStateSurface scale="page" title="Boom" testId="boom" />);
		const wrapper = screen.getByTestId('boom').parentElement;
		expect(wrapper?.className).toContain('min-h-0');
		expect(wrapper?.className).not.toContain('shrink-0');
	});

	test('titleRef reaches the h1 so the caller can move focus to it', () => {
		const ref = createRef<HTMLHeadingElement>();
		render(<ErrorStateSurface scale="page" title="Lost" titleRef={ref} />);
		expect(ref.current).toBe(screen.getByRole('heading', { level: 1 }));
		ref.current?.focus();
		expect(document.activeElement).toBe(ref.current);
	});

	test('afterDescription sits between the description and the actions', () => {
		render(
			<ErrorStateSurface
				title="Sent"
				description="Check your inbox."
				afterDescription={<span>hint</span>}
				actions={<button type="button">Home</button>}
				testId="sent"
			/>,
		);
		const order = [...screen.getByTestId('sent').children].map(
			(node) => node.textContent,
		);
		expect(order.indexOf('Check your inbox.')).toBeLessThan(
			order.indexOf('hint'),
		);
		expect(order.indexOf('hint')).toBeLessThan(order.indexOf('Home'));
	});

	test('an explicit ariaLive wins over the role default', () => {
		render(<ErrorStateSurface title="Soft" ariaLive="off" testId="soft" />);
		expect(screen.getByTestId('soft').getAttribute('aria-live')).toBe('off');
		expect(screen.getByTestId('soft').getAttribute('role')).toBe('alert');
	});
});
