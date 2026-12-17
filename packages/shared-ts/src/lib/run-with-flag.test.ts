import { describe, expect, test, vi } from 'vitest';

import { runWithFlag } from './run-with-flag';

describe('runWithFlag', () => {
	test('raises the flag during the task and lowers it after', async () => {
		const setFlag = vi.fn<(isOn: boolean) => void>();
		let during: boolean | undefined;

		await runWithFlag(setFlag, () => {
			during = setFlag.mock.calls.at(-1)?.[0];
			return Promise.resolve();
		});

		expect(during).toBe(true);
		expect(setFlag.mock.calls).toEqual([[true], [false]]);
	});

	test('lowers the flag and rethrows when the task fails', async () => {
		const setFlag = vi.fn<(isOn: boolean) => void>();

		await expect(
			runWithFlag(setFlag, () => Promise.reject(new Error('boom'))),
		).rejects.toThrow('boom');

		expect(setFlag.mock.calls).toEqual([[true], [false]]);
	});
});
