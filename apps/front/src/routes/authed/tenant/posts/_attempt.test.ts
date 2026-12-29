import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
	AttemptCancelledError,
	AttemptTimedOutError,
	createAttemptRegistry,
} from './_attempt';

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('createAttemptRegistry', () => {
	test('a new attempt supersedes the previous one', () => {
		const registry = createAttemptRegistry();
		const first = registry.begin();
		const second = registry.begin();

		expect(first.isCurrent()).toBe(false);
		expect(second.isCurrent()).toBe(true);
	});

	test('invalidate (close, unmount) supersedes the current attempt', () => {
		const registry = createAttemptRegistry();
		const attempt = registry.begin();

		registry.invalidate();

		expect(attempt.isCurrent()).toBe(false);
	});

	test('run resolves with the work while the attempt is current', async () => {
		const attempt = createAttemptRegistry().begin();

		await expect(attempt.run(Promise.resolve(7))).resolves.toBe(7);
	});

	test('run stops waiting as soon as the attempt is superseded', async () => {
		const registry = createAttemptRegistry();
		const attempt = registry.begin();
		const waiting = attempt.run(new Promise<number>(() => undefined));

		registry.invalidate();

		await expect(waiting).rejects.toBeInstanceOf(AttemptCancelledError);
	});

	test('run on an already superseded attempt rejects at once', async () => {
		const registry = createAttemptRegistry();
		const attempt = registry.begin();
		registry.invalidate();

		await expect(attempt.run(Promise.resolve(1))).rejects.toBeInstanceOf(
			AttemptCancelledError,
		);
	});

	test('no timer is left behind after resolve, reject, cancel or timeout', async () => {
		const registry = createAttemptRegistry(1000);
		const attempt = registry.begin();

		await attempt.run(Promise.resolve(1));
		expect(vi.getTimerCount()).toBe(0);

		await expect(attempt.run(Promise.reject(new Error('x')))).rejects.toThrow(
			'x',
		);
		expect(vi.getTimerCount()).toBe(0);

		const cancelled = attempt.run(new Promise<number>(() => undefined));
		const cancelledOutcome = cancelled.catch((error: unknown) => error);
		expect(vi.getTimerCount()).toBe(1);
		registry.invalidate();
		expect(await cancelledOutcome).toBeInstanceOf(AttemptCancelledError);
		expect(vi.getTimerCount()).toBe(0);

		const timed = registry.begin().run(new Promise<number>(() => undefined));
		const timedOutcome = timed.catch((error: unknown) => error);
		await vi.advanceTimersByTimeAsync(1001);
		expect(await timedOutcome).toBeInstanceOf(AttemptTimedOutError);
		expect(vi.getTimerCount()).toBe(0);
	});

	test('run gives up after the time limit', async () => {
		const attempt = createAttemptRegistry(1000).begin();
		const waiting = attempt.run(new Promise<number>(() => undefined));
		const outcome = waiting.catch((error: unknown) => error);

		await vi.advanceTimersByTimeAsync(1001);

		expect(await outcome).toBeInstanceOf(AttemptTimedOutError);
	});

	test('a failure after the person left is reported once; one after a newer attempt or a timeout is not', async () => {
		const registry = createAttemptRegistry(1000);
		const late = vi.fn<(error: unknown) => void>();
		let reject: (error: unknown) => void = () => undefined;
		const leaving = registry.begin().run(
			new Promise((_, fail) => {
				reject = fail;
			}),
			late,
		);
		leaving.catch(() => undefined);
		registry.invalidate();
		reject(new Error('left'));
		await vi.advanceTimersByTimeAsync(0);
		expect(late).toHaveBeenCalledTimes(1);

		const replaced = vi.fn<(error: unknown) => void>();
		let rejectOld: (error: unknown) => void = () => undefined;
		registry
			.begin()
			.run(
				new Promise((_, fail) => {
					rejectOld = fail;
				}),
				replaced,
			)
			.catch(() => undefined);
		registry.begin();
		rejectOld(new Error('replaced'));
		await vi.advanceTimersByTimeAsync(0);
		expect(replaced).not.toHaveBeenCalled();

		const slow = vi.fn<(error: unknown) => void>();
		let rejectSlow: (error: unknown) => void = () => undefined;
		registry
			.begin()
			.run(
				new Promise((_, fail) => {
					rejectSlow = fail;
				}),
				slow,
			)
			.catch(() => undefined);
		await vi.advanceTimersByTimeAsync(1500);
		rejectSlow(new Error('slow'));
		await vi.advanceTimersByTimeAsync(0);
		expect(slow).not.toHaveBeenCalled();
	});
});
