import { describe, expect, test } from 'vitest';

import { NullBrowserStorageAdapter } from './null-browser-storage-adapter';

describe('NullBrowserStorageAdapter', () => {
	test('keeps nothing: a write is never readable, even by another instance', () => {
		const first = new NullBrowserStorageAdapter();
		const second = new NullBrowserStorageAdapter();

		first.set('key', 'secret');

		expect(first.get('key')).toBeNull();
		expect(second.get('key')).toBeNull();
	});

	test('remove is a no-op', () => {
		expect(() => new NullBrowserStorageAdapter().remove('key')).not.toThrow();
	});
});
