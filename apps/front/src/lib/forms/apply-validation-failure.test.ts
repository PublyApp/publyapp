import { describe, expect, it, vi } from 'vitest';

import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import { applyValidationFailure } from './apply-validation-failure';

const validation = (
	fieldErrors: Record<string, string[]>,
	fieldErrorCodes?: Record<
		string,
		Array<{ code: string; params: Record<string, string> }>
	>,
): ApiFailure => ({
	kind: 'validation',
	status: 400,
	translationKey: undefined,
	detail: undefined,
	title: undefined,
	fieldErrors,
	fieldErrorCodes,
});

const translate = ({
	code,
	params,
}: {
	code: string;
	params: Record<string, string>;
}) => `${code}:${JSON.stringify(params)}`;

describe('applyValidationFailure', () => {
	it('sets the first message of each listed field and reports a mapping', () => {
		const set = vi.fn<(field: string, error: { message: string }) => void>();
		const mapped = applyValidationFailure(
			validation({ a: ['one', 'two'], b: ['three'], c: ['ignored'] }),
			['a', 'b'],
			set,
			translate,
		);
		expect(mapped).toBe(true);
		expect(set).toHaveBeenCalledTimes(2);
		expect(set).toHaveBeenCalledWith('a', { message: 'one' });
		expect(set).toHaveBeenCalledWith('b', { message: 'three' });
	});

	it('translates the code of a field instead of showing the server message', () => {
		const set = vi.fn<(field: string, error: { message: string }) => void>();
		applyValidationFailure(
			validation(
				{ password: ['Password must be at least 12 characters long'] },
				{ password: [{ code: 'min_length', params: { min: '12' } }] },
			),
			['password'],
			set,
			translate,
		);
		expect(set).toHaveBeenCalledExactlyOnceWith('password', {
			message: 'min_length:{"min":"12"}',
		});
	});

	it('reports no mapping for unknown fields or non-validation failures', () => {
		const set = vi.fn<(field: string, error: { message: string }) => void>();
		expect(
			applyValidationFailure(validation({ z: ['x'] }), ['a'], set, translate),
		).toBe(false);
		expect(
			applyValidationFailure(
				{ kind: 'network', message: 'offline' },
				['a'],
				set,
				translate,
			),
		).toBe(false);
		expect(set).not.toHaveBeenCalled();
	});
});
