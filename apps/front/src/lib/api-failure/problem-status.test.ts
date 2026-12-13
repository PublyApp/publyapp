import { describe, expect, test } from 'vitest';
import { problemFailure } from '~/lib/testing/problem-failure';

import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import {
	MALFORMED_ID_TRANSLATION_KEY,
	isProblemStatus,
} from './problem-status';

describe('isProblemStatus', () => {
	test('matches a problem with the exact status', () => {
		expect(isProblemStatus(problemFailure(404), 404)).toBe(true);
		expect(isProblemStatus(problemFailure(403), 403)).toBe(true);
	});

	test('rejects a different status', () => {
		expect(isProblemStatus(problemFailure(404), 403)).toBe(false);
		expect(isProblemStatus(problemFailure(400), 404)).toBe(false);
	});

	test('ignores the translation key when none is requested', () => {
		expect(isProblemStatus(problemFailure(400, 'anything'), 400)).toBe(true);
		expect(isProblemStatus(problemFailure(400), 400)).toBe(true);
	});

	test('matches the requested translation key exactly', () => {
		expect(
			isProblemStatus(
				problemFailure(400, MALFORMED_ID_TRANSLATION_KEY),
				400,
				MALFORMED_ID_TRANSLATION_KEY,
			),
		).toBe(true);
		expect(
			isProblemStatus(
				problemFailure(400, 'other'),
				400,
				MALFORMED_ID_TRANSLATION_KEY,
			),
		).toBe(false);
		expect(
			isProblemStatus(problemFailure(400), 400, MALFORMED_ID_TRANSLATION_KEY),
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
