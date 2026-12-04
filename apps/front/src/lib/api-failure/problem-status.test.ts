import { describe, expect, test } from 'vitest';

import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import {
	MALFORMED_ID_TRANSLATION_KEY,
	isProblemStatus,
} from './problem-status';

const problem = (status: number, translationKey?: string): ApiFailure => ({
	kind: 'problem',
	status,
	translationKey,
	detail: undefined,
	title: undefined,
});

describe('isProblemStatus', () => {
	test('matches a problem with the exact status', () => {
		expect(isProblemStatus(problem(404), 404)).toBe(true);
		expect(isProblemStatus(problem(403), 403)).toBe(true);
	});

	test('rejects a different status', () => {
		expect(isProblemStatus(problem(404), 403)).toBe(false);
		expect(isProblemStatus(problem(400), 404)).toBe(false);
	});

	test('ignores the translation key when none is requested', () => {
		expect(isProblemStatus(problem(400, 'anything'), 400)).toBe(true);
		expect(isProblemStatus(problem(400), 400)).toBe(true);
	});

	test('matches the requested translation key exactly', () => {
		expect(
			isProblemStatus(
				problem(400, MALFORMED_ID_TRANSLATION_KEY),
				400,
				MALFORMED_ID_TRANSLATION_KEY,
			),
		).toBe(true);
		expect(
			isProblemStatus(problem(400, 'other'), 400, MALFORMED_ID_TRANSLATION_KEY),
		).toBe(false);
		expect(
			isProblemStatus(problem(400), 400, MALFORMED_ID_TRANSLATION_KEY),
		).toBe(false);
	});

	test('rejects every non-problem failure variant', () => {
		const failures: ApiFailure[] = [
			{
				kind: 'validation',
				status: 422,
				translationKey: undefined,
				detail: undefined,
				title: undefined,
				fieldErrors: {},
			},
			{ kind: 'network', message: 'offline' },
			{ kind: 'abort' },
			{ kind: 'unknown', message: 'boom' },
		];

		for (const failure of failures) {
			expect(isProblemStatus(failure, 422)).toBe(false);
		}
	});
});
