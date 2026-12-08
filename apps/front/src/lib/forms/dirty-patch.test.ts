/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import type { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';

import { buildDirtyPatch, commitDirtyFields } from './dirty-patch';
import { saveDirtyPatch } from './save-dirty-patch';

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<typeof displayLocalMutationFailure>(
		async () => undefined,
	),
}));

describe('buildDirtyPatch', () => {
	it('keeps only dirty fields, trimmed, empty as null', () => {
		expect(
			buildDirtyPatch({ a: ' x ', b: '  ', c: 'y' }, { a: true, b: true }, [
				'a',
				'b',
				'c',
			]),
		).toEqual({ a: 'x', b: null });
	});
});

describe('commitDirtyFields', () => {
	it('resets only the dirty fields at their new values', () => {
		const { result } = renderHook(() =>
			useForm({ defaultValues: { a: '', b: '' } }),
		);
		const resetField = vi.spyOn(result.current, 'resetField');
		commitDirtyFields(result.current, { a: '1', b: '2' }, { a: true }, [
			'a',
			'b',
		]);
		expect(resetField).toHaveBeenCalledTimes(1);
		expect(resetField).toHaveBeenCalledWith('a', { defaultValue: '1' });
	});
});

describe('saveDirtyPatch', () => {
	const run = (send: () => Promise<undefined>) => {
		const onSaved = vi.fn<() => Promise<undefined>>(async () => undefined);
		const setServerError = vi.fn<(message: string) => void>();
		const setShouldLogout = vi.fn<(shouldLogout: boolean) => void>();
		const done = saveDirtyPatch({
			send,
			onSaved,
			fallbackMessage: 'fallback',
			setServerError,
			setShouldLogout,
		});
		return { done, onSaved, setServerError, setShouldLogout };
	};

	it('runs onSaved after a successful send', async () => {
		const r = run(async () => undefined);
		await r.done;
		expect(r.setServerError).toHaveBeenCalledWith('');
		expect(r.onSaved).toHaveBeenCalledTimes(1);
	});

	it('sets the server error and skips onSaved on failure', async () => {
		const r = run(async () => {
			throw new Error('boom');
		});
		await r.done;
		expect(r.onSaved).not.toHaveBeenCalled();
		expect(r.setServerError).toHaveBeenCalledTimes(2);
		expect(r.setShouldLogout).not.toHaveBeenCalled();
	});
});
