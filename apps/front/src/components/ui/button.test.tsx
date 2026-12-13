/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { Button } from './button';
import { buttonVariants } from './button.variants';

const SIZE_RADIUS_TOKENS = [
	// #2292: default, sm and the 36px icon button all use the 14px control
	// radius (the prototype's one-step-larger scale). xs/icon-xs and
	// icon-sm keep their deliberate smaller steps.
	['default', 'var(--publy-radius-control)'],
	['xs', 'var(--publy-radius-chip)'],
	['sm', 'var(--publy-radius-control)'],
	['lg', 'var(--publy-radius-control)'],
	['icon', 'var(--publy-radius-control)'],
	['icon-xs', 'var(--publy-radius-chip)'],
	['icon-sm', 'var(--publy-radius-small-control)'],
	['icon-lg', 'var(--publy-radius-control)'],
] as const;

const VARIANT_CHROME_FRAGMENTS = [
	['default', 'bg-primary'],
	['outline', 'bg-background'],
	['secondary', 'bg-secondary'],
	['ghost', 'hover:bg-[color-mix('],
	['destructive', 'bg-(--publy-destructive-soft)'],
	['link', 'text-primary'],
] as const;

describe('buttonVariants', () => {
	test.each(SIZE_RADIUS_TOKENS)(
		'size=%s uses the matching control radius token',
		(size, radiusToken) => {
			expect(buttonVariants({ size })).toContain(radiusToken);
		},
	);

	test.each(VARIANT_CHROME_FRAGMENTS)(
		'variant=%s applies its chrome classes',
		(variant, expectedFragment) => {
			expect(buttonVariants({ variant })).toContain(expectedFragment);
		},
	);
});

describe('Button loading (#2634)', () => {
	test('a busy button keeps its label, is disabled and carries aria-busy', () => {
		const { rerender } = render(<Button>Save</Button>);
		const resting = screen.getByRole('button', { name: 'Save' });
		expect(resting.getAttribute('aria-busy')).toBeNull();
		expect(resting.querySelector('[data-spinner]')).toBeNull();

		rerender(<Button loading>Save</Button>);
		const busy = screen.getByRole('button', { name: 'Save' });
		expect(busy.getAttribute('aria-busy')).toBe('true');
		expect((busy as HTMLButtonElement).disabled).toBe(true);
		expect(busy.textContent).toBe('Save');
		expect(busy.querySelector('[data-spinner]')).not.toBeNull();
	});
});
