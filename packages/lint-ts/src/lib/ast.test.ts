import assert from 'node:assert/strict';

import { describe, it } from 'vitest';

import { getContextFilename } from './ast.ts';

describe('getContextFilename', () => {
	it('returns the linted file name unchanged', () => {
		assert.strictEqual(
			getContextFilename({ filename: 'apps/front/src/example.tsx' }),
			'apps/front/src/example.tsx',
		);
	});

	it('preserves an empty string file name', () => {
		assert.strictEqual(getContextFilename({ filename: '' }), '');
	});

	it('returns an empty string when the context has no file name', () => {
		assert.strictEqual(getContextFilename({}), '');
		assert.strictEqual(getContextFilename({ filename: undefined }), '');
		assert.strictEqual(getContextFilename({ filename: null }), '');
	});

	it('returns an empty string when the file name is not a string', () => {
		for (const filename of [42, true, {}, []]) {
			assert.strictEqual(getContextFilename({ filename }), '');
		}
	});
});
