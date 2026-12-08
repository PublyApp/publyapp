import { describe, expect, it, vi } from 'vitest';

import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import { applyValidationFailure } from './apply-validation-failure';

const validation = (fieldErrors: Record<string, string[]>): ApiFailure => ({
	kind: 'validation',
	status: 400,
	translationKey: undefined,
	detail: undefined,
	title: undefined,
	fieldErrors,
});

describe('applyValidationFailure', () => {
	it('sets the first message of each listed field and reports a mapping', () => {
		const set = vi.fn<(field: string, error: { message: string }) => void>();
		const mapped = applyValidationFailure(
			validation({ a: ['one', 'two'], b: ['three'], c: ['ignored'] }),
			['a', 'b'],
			set,
		);
		expect(mapped).toBe(true);
		expect(set).toHaveBeenCalledTimes(2);
		expect(set).toHaveBeenCalledWith('a', { message: 'one' });
		expect(set).toHaveBeenCalledWith('b', { message: 'three' });
	});

	it('reports no mapping for unknown fields or non-validation failures', () => {
		const set = vi.fn<(field: string, error: { message: string }) => void>();
		expect(applyValidationFailure(validation({ z: ['x'] }), ['a'], set)).toBe(
			false,
		);
		expect(
			applyValidationFailure(
				{ kind: 'network', message: 'offline' },
				['a'],
				set,
			),
		).toBe(false);
		expect(set).not.toHaveBeenCalled();
	});
});
