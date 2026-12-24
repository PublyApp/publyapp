/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { FIELD_SURFACE } from './field-surface';
import { Input } from './input';

afterEach(cleanup);

describe('Input', () => {
	test('preserves input semantics and uses the shared form-control state matrix', () => {
		render(<Input type="text" />);

		const input = screen.getByRole('textbox');
		const classes = new Set(input.className.split(/\s+/));

		expect(input.getAttribute('data-slot')).toBe('input');
		expect(input.getAttribute('type')).toBe('text');
		// radan-ui's own field: fill, hairline, radius, 44/40 px, focus and invalid.
		for (const token of [
			'border',
			'border-input',
			'bg-field',
			'rounded-input',
			'shadow-raised-control',
			'h-11',
			'md:h-10',
			'text-base',
			'md:text-sm',
			'focus-visible:border-ring',
			'focus-visible:ring-3',
			'focus-visible:ring-ring/30',
			'aria-invalid:border-field-invalid',
			'aria-invalid:ring-field-invalid-ring',
			'aria-invalid:focus-visible:border-destructive',
			'disabled:pointer-events-none',
			'disabled:cursor-not-allowed',
			'disabled:opacity-50',
		]) {
			expect(classes).toContain(token);
		}
		for (const token of ['bg-input/50', 'border-border', 'md:h-9']) {
			expect(classes).not.toContain(token);
		}
	});

	test('carries every class of the shared field surface (radan-ui look)', () => {
		render(<Input />);

		const classes = new Set(screen.getByRole('textbox').className.split(/\s+/));
		for (const token of FIELD_SURFACE.split(' ')) {
			expect(classes).toContain(token);
		}
	});
});
