/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const toastMocks = vi.hoisted(() => ({
	default:
		vi.fn<
			(message: string, description?: string, durationMs?: number) => void
		>(),
	error:
		vi.fn<
			(message: string, description?: string, durationMs?: number) => void
		>(),
	info: vi.fn<
		(message: string, description?: string, durationMs?: number) => void
	>(),
	success:
		vi.fn<
			(message: string, description?: string, durationMs?: number) => void
		>(),
	warning:
		vi.fn<
			(message: string, description?: string, durationMs?: number) => void
		>(),
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
	}),
}));

vi.mock('~/lib/flags', () => ({
	FEATURES: { dev: { fieldValidationDemoEnabled: true } },
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: toastMocks,
}));

import { renderRouteComponent } from '~/__tests__/support/render-route';

import { Route } from './field-validation';

afterEach(cleanup);

describe('field-validation route', () => {
	test('renders real Sonner toast fixtures with messages and descriptions', () => {
		renderRouteComponent(Route);

		for (const variant of ['success', 'error', 'warning', 'info'] as const) {
			fireEvent.click(screen.getByTestId(`toast-contrast-${variant}`));
			// The fixture passes an explicit long duration (#2260): Sonner's 4 s
			// default auto-dismiss was the binding constraint on every contrast
			// measurement, so the fixture — this spec's only entry point — asks for
			// one far beyond any run.
			expect(toastMocks[variant]).toHaveBeenCalledWith(
				'active',
				'description',
				600_000,
			);
		}

		fireEvent.click(screen.getByTestId('toast-contrast-default'));
		expect(toastMocks.default).toHaveBeenCalledWith(
			'active',
			'description',
			600_000,
		);
	});

	test('authors inert compiled-style probes for focus and invalid focus', () => {
		renderRouteComponent(Route);

		const focusProbe = screen.getByTestId('outline-expected-focus');
		const invalidProbe = screen.getByTestId('outline-expected-invalid-focus');
		const focusClasses = new Set(focusProbe.className.split(/\s+/));
		const invalidClasses = new Set(invalidProbe.className.split(/\s+/));

		for (const probe of [focusProbe, invalidProbe]) {
			expect(probe.getAttribute('aria-hidden')).toBe('true');
			const classes = new Set(probe.className.split(/\s+/));
			for (const token of [
				'fixed',
				'pointer-events-none',
				'size-px',
				'opacity-0',
				'border',
				'bg-input/50',
				'shadow-[var(--publy-shadow-input)]',
				'ring-3',
			]) {
				expect(classes).toContain(token);
			}
		}

		expect(focusClasses).toContain('border-ring');
		expect(focusClasses).toContain('ring-ring/30');
		expect(invalidClasses).toContain('border-destructive');
		expect(invalidClasses).toContain('ring-destructive/20');
		expect(invalidClasses).toContain('dark:ring-destructive/40');
	});
});
