import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
	API_BUILD_DIRECTORY,
	STAMP_FILE,
	TEST_ASSEMBLY,
	stampContent,
	stampProblem,
	verifyApiBuild,
} from './ci-api-build-stamp.ts';

describe('stampProblem', () => {
	const stamp = stampContent('abc123');

	it('accepts a stamp of the same commit with the test assembly present', () => {
		expect(stampProblem(stamp, 'abc123', true)).toBeNull();
	});

	it('fails closed on a missing stamp', () => {
		expect(stampProblem(undefined, 'abc123', true)).toMatch(/missing/);
	});

	it('fails closed on another commit', () => {
		expect(stampProblem(stamp, 'def456', true)).toMatch(/abc123.*def456/);
	});

	it('fails closed without a commit, on a broken stamp or without the assembly', () => {
		expect(stampProblem(stamp, undefined, true)).toMatch(/GITHUB_SHA/);
		expect(stampProblem(stamp, '', true)).toMatch(/GITHUB_SHA/);
		expect(stampProblem('{', 'abc123', true)).toMatch(/not valid JSON/);
		expect(stampProblem(stamp, 'abc123', false)).toMatch(/PublyApp.Api.Tests/);
	});
});

describe('verifyApiBuild', () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const root of roots.splice(0)) {
			rmSync(root, { recursive: true, force: true });
		}
	});
	const prebuilt = (commit: string): string => {
		const root = mkdtempSync(path.join(tmpdir(), 'api-build-'));
		roots.push(root);
		const directory = path.join(root, API_BUILD_DIRECTORY);
		mkdirSync(path.dirname(path.join(directory, TEST_ASSEMBLY)), {
			recursive: true,
		});
		writeFileSync(path.join(directory, TEST_ASSEMBLY), '');
		writeFileSync(path.join(directory, STAMP_FILE), stampContent(commit));
		return root;
	};

	it('passes for the matching commit and throws for another one', () => {
		const root = prebuilt('abc123');
		expect(() => {
			verifyApiBuild('abc123', root);
		}).not.toThrow();
		expect(() => {
			verifyApiBuild('def456', root);
		}).toThrow(/built from abc123/);
	});

	it('throws when nothing was downloaded', () => {
		const root = mkdtempSync(path.join(tmpdir(), 'api-build-'));
		roots.push(root);
		expect(() => {
			verifyApiBuild('abc123', root);
		}).toThrow(/artifact is missing/);
	});
});
