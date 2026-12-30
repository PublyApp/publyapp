import { describe, expect, it } from 'vitest';

import { incompleteReason, type Report } from './react-doctor-gate.ts';

const complete = {
	ok: true,
	error: null,
	projects: [{ complete: true, skippedChecks: [] }],
};

describe('react-doctor-gate incompleteReason', () => {
	it('accepts a complete report', () => {
		expect(incompleteReason(complete)).toBeNull();
	});

	it.each([
		['null', null],
		['not ok', { ...complete, ok: false }],
		['error set', { ...complete, error: 'boom' }],
		['no projects list', { ok: true, error: null }],
		['skipped project', { ...complete, skippedProjects: ['a'] }],
		[
			'incomplete project',
			{ ...complete, projects: [{ complete: false, skippedChecks: [] }] },
		],
		[
			'skipped check',
			{
				...complete,
				projects: [{ complete: true, skippedChecks: ['dead-code'] }],
			},
		],
	])('rejects %s', (_name, report) => {
		expect(incompleteReason(report as Report | null)).not.toBeNull();
	});
});
