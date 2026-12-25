import { describe, expect, test } from 'vitest';

import { getFailureMessage, toApiFailure } from './to-api-failure';
import type { ApiFailure, ProblemFailure, ValidationFailure } from './types';

// `ApiFailure` is a discriminated union, so property reads (`status`,
// `fieldErrors`, ...) must happen on a narrowed variant. Each helper asserts
// the expected kind once and hands back the narrowed type; the single cast is
// guarded by the assertion immediately above it.
const expectValidation = (failure: ApiFailure): ValidationFailure => {
	expect(failure.kind).toBe('validation');
	return failure as ValidationFailure;
};

const expectProblem = (failure: ApiFailure): ProblemFailure => {
	expect(failure.kind).toBe('problem');
	return failure as ProblemFailure;
};

test('maps body/problem-first status via problemDetails.status ?? responseStatusCode ?? 500', () => {
	const payload = {
		status: 500,
		responseStatusCode: 401,
		detail: 'root detail',
		body: {
			status: 422,
			responseStatusCode: 499,
			detail: 'body detail',
			errors: {
				email: ['invalid'],
			},
		},
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
	expect(failure.detail).toBe('body detail');
	expect(failure.fieldErrors).toEqual({
		email: ['invalid'],
	});
});

test('parses nested error container when body is empty and status resolves from wrapper', () => {
	const payload = {
		error: {
			errors: {
				email: ['required'],
			},
		},
		responseStatusCode: 422,
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
	expect(failure.fieldErrors).toEqual({ email: ['required'] });
});

test('prefers nested error payload over empty wrapper metadata when nested contains validation errors', () => {
	const payload = {
		title: 'wrapped',
		responseStatusCode: 422,
		error: {
			errors: {
				password: ['too weak'],
			},
		},
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
	expect(failure.fieldErrors).toEqual({ password: ['too weak'] });
});

test('parses nested error container before wrapper for validation', () => {
	const payload = {
		title: 'wrapped',
		responseStatusCode: 400,
		error: {
			errors: {
				email: ['required'],
			},
		},
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(400);
	expect(failure.fieldErrors).toEqual({ email: ['required'] });
});

test('uses nested validation status over wrapper response status', () => {
	const payload = {
		responseStatusCode: 400,
		title: 'wrapper',
		error: {
			status: 422,
			errors: {
				password: ['too weak'],
			},
		},
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
	expect(failure.fieldErrors).toEqual({ password: ['too weak'] });
});

test('uses body errors with wrapper response status when body.status is missing', () => {
	const payload = {
		responseStatusCode: 422,
		body: {
			errors: {
				name: ['is required'],
			},
			detail: 'nested validation',
		},
		title: 'ignored',
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
});

test('uses wrapper responseStatusCode for validation when nested responseStatusCode is present', () => {
	const payload = {
		responseStatusCode: 422,
		error: {
			responseStatusCode: 499,
			errors: {
				name: ['is required'],
			},
		},
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
	expect(failure.fieldErrors).toEqual({
		name: ['is required'],
	});
});

test('uses wrapper responseStatusCode instead of wrapper status for validation when selected status is missing', () => {
	const payload = {
		status: 409,
		responseStatusCode: 422,
		body: {
			responseStatusCode: 499,
			errors: {
				email: ['required'],
			},
		},
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
	expect(failure.fieldErrors).toEqual({
		email: ['required'],
	});
});

test('uses body status then wrapper response/status fallback for problem failures', () => {
	const payload = {
		responseStatusCode: 500,
		status: 501,
		body: {
			title: 'body title',
			detail: 'bad shape',
		},
	};

	const failure = expectProblem(toApiFailure(payload));
	expect(failure.status).toBe(500);
});

test('uses wrapper responseStatusCode when body responseStatusCode is set without a status', () => {
	const payload = {
		responseStatusCode: 401,
		body: {
			responseStatusCode: 499,
			detail: 'body detail',
		},
	};

	const failure = expectProblem(toApiFailure(payload));
	expect(failure.status).toBe(401);
	expect(failure.detail).toBe('body detail');
});

test('maps transport-level error when body is missing and fallback is responseStatusCode', () => {
	const payload = {
		responseStatusCode: 400,
		detail: 'transport detail',
		title: 'transport title',
	};

	const failure = expectProblem(toApiFailure(payload));
	expect(failure.status).toBe(400);
	expect(failure.detail).toBe('transport detail');
	expect(failure.title).toBe('transport title');
});

test('maps fallback status to 500 when no status-like fields are available', () => {
	const payload = {
		detail: 'unresolved',
	};

	const failure = expectProblem(toApiFailure(payload));
	expect(failure.status).toBe(500);
	expect(failure.detail).toBe('unresolved');
});

test('maps 422 validation body with field errors', () => {
	const payload = {
		body: {
			status: 422,
			responseStatusCode: 400,
			errors: {
				email: ['required'],
				name: ['too short', 'invalid'],
			},
		},
		title: 'outer title',
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.status).toBe(422);
	expect(failure.fieldErrors).toEqual({
		email: ['required'],
		name: ['too short', 'invalid'],
	});
});

test('maps unknown Error to unknown failure', () => {
	const failure = toApiFailure(new Error('boom'));
	expect(failure.kind).toBe('unknown');
	expect(failure).toMatchObject({ message: 'boom' });
});

test('falls back to 500 for out-of-range response status', () => {
	const failure = expectProblem(
		toApiFailure({
			responseStatusCode: 700,
			title: 'ignored',
		}),
	);

	expect(failure.status).toBe(500);
});

test('lower-camels the PascalCase field-error keys FluentValidation.ToDictionary() actually sends', () => {
	// A real API 422 body shape (ReqBodyValidationFilter.cs -> ValidationResult.ToDictionary()):
	// keys are the rule's PropertyName verbatim, not the wire's camelCase convention.
	const payload = {
		body: {
			status: 422,
			responseStatusCode: 422,
			errors: {
				Email: ['Email is required'],
				NewPassword: ['Password must be at least 12 characters'],
				ID: ['must be a valid id'],
			},
		},
	};

	const failure = expectValidation(toApiFailure(payload));
	expect(failure.fieldErrors).toEqual({
		email: ['Email is required'],
		newPassword: ['Password must be at least 12 characters'],
		id: ['must be a valid id'],
	});
});

describe('getFailureMessage translationKey resolution (#2209)', () => {
	const translate = (key: string): string | undefined =>
		({ 'publication-rendition-locked': 'Déjà publiée' })[key];
	const conflict = {
		responseStatusCode: 409,
		translationKey: 'publication-rendition-locked',
		detail: 'This publication is already published',
	};

	test('a translated key wins over the API detail, which is always English', () => {
		expect(getFailureMessage(toApiFailure(conflict), { translate })).toBe(
			'Déjà publiée',
		);
	});

	test('a 422 carrying a key is translated too', () => {
		expect(
			getFailureMessage(
				toApiFailure({
					responseStatusCode: 422,
					translationKey: 'publication-rendition-locked',
					detail: 'Acme main: Segment 1 is too long',
					errors: { overrides: ['Acme main: Segment 1 is too long'] },
				}),
				{ translate },
			),
		).toBe('Déjà publiée');
	});

	test('an untranslated key, or no translator, keeps the detail', () => {
		expect(
			getFailureMessage(
				toApiFailure({ ...conflict, translationKey: 'unknown-key' }),
				{ translate },
			),
		).toBe(conflict.detail);
		expect(getFailureMessage(toApiFailure(conflict))).toBe(conflict.detail);
	});

	test("hands the problem's extension members (Kiota additionalData) to the resolver", () => {
		const received: unknown[] = [];
		const message = getFailureMessage(
			toApiFailure({
				responseStatusCode: 422,
				translationKey: 'publish-rendition-invalid',
				detail: 'Bluesky: Segment 2: the text is too long.',
				errors: { overrides: ['Bluesky: Segment 2: the text is too long.'] },
				additionalData: {
					reason: 'SegmentTextTooLong',
					destination: 'Bluesky',
					segmentNumber: 2,
				},
			}),
			{
				translate: (_key, extensions) => {
					received.push(extensions);
					return undefined;
				},
			},
		);

		// The members, plus the problem's `detail` for resolvers that read a
		// number out of it (the roles limit).
		expect(received).toEqual([
			{
				reason: 'SegmentTextTooLong',
				destination: 'Bluesky',
				segmentNumber: 2,
				detail: 'Bluesky: Segment 2: the text is too long.',
			},
		]);
		expect(message).toBe('Bluesky: Segment 2: the text is too long.');
	});
});

test.each([
	'Failed to fetch',
	'Load failed',
	'NetworkError when attempting to fetch resource.',
	'fetch failed',
])(
	'classifies the TypeError "%s" as a network failure (Chrome, Safari, Firefox, Node)',
	(message) => {
		expect(toApiFailure(new TypeError(message)).kind).toBe('network');
	},
);

test('does not classify an unrelated TypeError as a network failure', () => {
	expect(toApiFailure(new TypeError('x is not a function')).kind).not.toBe(
		'network',
	);
});

describe('toApiFailure field errors in Kiota shape', () => {
	test('reads errors held under additionalData like the plain shape', () => {
		const kiota = toApiFailure({
			responseStatusCode: 422,
			errors: { additionalData: { FirstName: ['required'] } },
		});
		const plain = toApiFailure({
			responseStatusCode: 422,
			errors: { FirstName: ['required'] },
		});

		expect(kiota).toMatchObject({
			kind: 'validation',
			fieldErrors: { firstName: ['required'] },
		});
		expect(plain).toMatchObject({ kind: 'validation' });
	});
});

describe('toApiFailure field error codes', () => {
	const codes = [{ code: 'min_length', params: { min: '12' } }];

	test('reads errorCodes next to errors, under camelCase field names', () => {
		const failure = toApiFailure({
			responseStatusCode: 422,
			errors: { Password: ['Password must be at least 12 characters long'] },
			errorCodes: { Password: codes },
		});

		expect(failure).toMatchObject({
			kind: 'validation',
			fieldErrorCodes: { password: codes },
		});
	});

	test('reads errorCodes held under additionalData (Kiota shape)', () => {
		const failure = toApiFailure({
			responseStatusCode: 422,
			errors: { additionalData: { Password: ['too short'] } },
			errorCodes: { additionalData: { Password: codes } },
		});

		expect(failure).toMatchObject({
			kind: 'validation',
			fieldErrorCodes: { password: codes },
		});
	});

	test('keeps numeric params as text and drops entries without a code', () => {
		const failure = toApiFailure({
			responseStatusCode: 422,
			errors: { Name: ['too long'] },
			errorCodes: {
				Name: [{ code: 'max_length', params: { max: 128 } }, { params: {} }],
			},
		});

		expect(failure).toMatchObject({
			fieldErrorCodes: {
				name: [{ code: 'max_length', params: { max: '128' } }],
			},
		});
	});

	test('has no codes when the API sent none', () => {
		const failure = toApiFailure({
			responseStatusCode: 422,
			errors: { Name: ['too long'] },
		});

		expect(failure).toMatchObject({ kind: 'validation' });
		expect(failure).toHaveProperty('fieldErrorCodes', undefined);
	});
});

test('an Error with a responseStatusCode never copies its message into detail', () => {
	const error = Object.assign(
		new Error('connect ECONNREFUSED internal-db:5432'),
		{
			responseStatusCode: 502,
		},
	);

	const failure = toApiFailure(error);

	expect(failure).toMatchObject({ kind: 'problem', status: 502 });
	expect(JSON.stringify(failure)).not.toContain('internal-db');
});
