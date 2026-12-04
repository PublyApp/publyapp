import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';

import { repoRoot } from './repo-root.ts';

const codeownersPath = path.join(repoRoot(), '.github/CODEOWNERS');
const justfilePath = path.join(repoRoot(), 'justfile');
const centralWorkflowPath = path.join(repoRoot(), '.github/workflows/ci.yml');
const requiredPatterns = [
	'/.github/workflows/**',
	'/packages/scripts-ts/src/ci-*.ts',
	'/packages/scripts-ts/src/check-ci-gate-structure.ts',
	'/packages/scripts-ts/src/ci-gate-manifest.json',
	'/.github/CODEOWNERS',
	'/packages/scripts-ts/src/codeowners-contract.test.ts',
	'/packages/scripts-ts/src/check-quality-ratchet.ts',
	'/packages/scripts-ts/src/check-quality-ratchet.test.ts',
	'/packages/scripts-ts/src/quality-baseline.json',
	'/packages/scripts-ts/package.json',
	'/package.json',
	'/pnpm-workspace.yaml',
	'/pnpm-lock.yaml',
	'/patches/**',
];
const protectedPaths = [
	'/.github/workflows/ci.yml',
	'/packages/scripts-ts/src/ci-x.ts',
	'/packages/scripts-ts/src/check-ci-gate-structure.ts',
	'/packages/scripts-ts/src/ci-gate-manifest.json',
	'/.github/CODEOWNERS',
	'/packages/scripts-ts/src/codeowners-contract.test.ts',
	'/packages/scripts-ts/src/check-quality-ratchet.ts',
	'/packages/scripts-ts/src/check-quality-ratchet.test.ts',
	'/packages/scripts-ts/src/quality-baseline.json',
	'/packages/scripts-ts/package.json',
	'/package.json',
	'/pnpm-workspace.yaml',
	'/pnpm-lock.yaml',
	'/patches/**',
];

// @ts-expect-error rung-0: add proper type in later rung
const globToRegex = (pattern) => {
	const normalized = pattern.replace(/^\/+/, '');
	const escaped = normalized
		.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
		.replaceAll('**', '§DOUBLE_STAR§')
		.replaceAll('*', '[^/]*')
		.replaceAll('§DOUBLE_STAR§', '.*');

	return new RegExp(`^${escaped}$`);
};

// @ts-expect-error rung-0: add proper type in later rung
const parseEntries = (contents) =>
	contents
		.split('\n')
		// @ts-expect-error rung-0: add proper type in later rung
		.map((line) => line.trim())
		// @ts-expect-error rung-0: add proper type in later rung
		.filter((line) => line !== '' && !line.startsWith('#'))
		// @ts-expect-error rung-0: add proper type in later rung
		.map((line) => {
			const [pattern, ...owners] = line.split(/\s+/);
			return { pattern, owners };
		});

// @ts-expect-error rung-0: add proper type in later rung
const assertCodeownersContract = (contents) => {
	const entries = parseEntries(contents);
	assert.ok(entries.length > 0, 'CODEOWNERS must contain at least one rule');

	for (const { pattern, owners } of entries) {
		assert.ok(owners.length > 0, `${pattern} must have at least one owner`);
		assert.ok(
			!owners.includes('*'),
			`${pattern} must not grant ownership to *`,
		);
	}

	for (const pattern of requiredPatterns) {
		const matchingEntries = entries.filter(
			// @ts-expect-error rung-0: add proper type in later rung
			(entry) => entry.pattern === pattern,
		);

		assert.equal(
			matchingEntries.length,
			1,
			`${pattern} must have exactly one rule`,
		);
		assert.ok(
			matchingEntries[0].owners.includes('@radandevist'),
			`${pattern} must be owned by @radandevist`,
		);
	}

	for (const path of protectedPaths) {
		// @ts-expect-error rung-0: add proper type in later rung
		const matchingEntries = entries.filter((entry) =>
			globToRegex(entry.pattern).test(path.replace(/^\/+/, '')),
		);
		const effectiveOwners = matchingEntries.at(-1)?.owners;

		assert.deepEqual(
			effectiveOwners,
			['@radandevist'],
			`${path} must resolve to exactly @radandevist`,
		);
	}
};

const validContents = readFileSync(codeownersPath, 'utf8');
const justfileContents = readFileSync(justfilePath, 'utf8');
const centralWorkflowContents = readFileSync(centralWorkflowPath, 'utf8');

const codeownersInvocation =
	'pnpm --filter scripts-ts exec vitest run src/codeowners-contract.test.ts';
const codeownersTestPath = 'src/codeowners-contract.test.ts';

const localCiDrift = justfileContents.match(
	/^ci-drift:\n([\s\S]*?)(?=^\S|(?![\s\S]))/m,
)?.[1];

// The serial `verification` job was split into parallel jobs; the batched
// `Test CI guard suite` step in the `guards` job is the one that runs this
// contract now, so the wiring check reads that step.
const centralGuardRunBlock = parse(centralWorkflowContents).jobs[
	'guards'
]?.steps.find(
	// @ts-expect-error rung-0: add proper type in later rung
	(step) => step.name === 'Test CI guard suite',
)?.run;

// @ts-expect-error rung-0: add proper type in later rung
const executableLines = (block) =>
	block
		.split('\n')
		// @ts-expect-error rung-0: add proper type in later rung
		.map((line) => line.trim())
		// @ts-expect-error rung-0: add proper type in later rung
		.filter((line) => line !== '' && !line.startsWith('#'));

// @ts-expect-error rung-0: add proper type in later rung
const assertRunsInvocation = (
	block,
	where,
	invocation = codeownersInvocation,
) => {
	assert.ok(
		executableLines(block).some((line) => line.includes(invocation)),
		`${where} must run the CODEOWNERS contract from an executable line: \`${invocation}\``,
	);
};

test('CI controls are owned by the repository owner', () => {
	assertCodeownersContract(validContents);
});

test('a later overlapping rule cannot override CI ownership', () => {
	assert.throws(
		() =>
			assertCodeownersContract(
				`${validContents}\n/packages/scripts-ts/** @someone-else`,
			),
		/ci-x\.ts/,
	);
});

test('a CI ownership rule cannot grant an additional owner', () => {
	assert.throws(
		() =>
			assertCodeownersContract(
				validContents.replace(
					'/packages/scripts-ts/src/ci-*.ts @radandevist',
					'/packages/scripts-ts/src/ci-*.ts @radandevist @someone-else',
				),
			),
		/must resolve to exactly @radandevist/,
	);
});

test('the normal local CI gate runs the CODEOWNERS contract', () => {
	assert.ok(localCiDrift, 'justfile must define the ci-drift recipe');
	assertRunsInvocation(localCiDrift, 'ci-drift');
});

test('a commented-out ci-drift invocation fails the local wiring check', () => {
	assert.ok(localCiDrift, 'justfile must define the ci-drift recipe');
	assert.throws(
		() =>
			assertRunsInvocation(
				localCiDrift.replace(codeownersInvocation, `# ${codeownersInvocation}`),
				'ci-drift',
			),
		/ci-drift must run the CODEOWNERS contract from an executable line/,
	);
});

test('the central guard battery lane runs the CODEOWNERS contract', () => {
	assert.ok(
		typeof centralGuardRunBlock === 'string',
		'ci.yml must define the central CI guard suite step',
	);
	assertRunsInvocation(
		centralGuardRunBlock,
		'central CI guard fixtures',
		codeownersTestPath,
	);
});

test('a commented-out central guard invocation fails the workflow wiring check', () => {
	assert.ok(
		typeof centralGuardRunBlock === 'string',
		'ci.yml must define the central CI guard suite step',
	);
	assert.throws(
		() =>
			assertRunsInvocation(
				centralGuardRunBlock.replace(codeownersTestPath, '# removed'),
				'central CI guard fixtures',
			),
		/central CI guard fixtures must run the CODEOWNERS contract from an executable line/,
	);
});
