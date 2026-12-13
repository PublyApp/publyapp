import { describe, expect, test, vi } from 'vitest';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { logger } from '@org/shared-ts/lib/logger';
import { redactMeta } from '@org/shared-ts/lib/logger/log-redaction';
import type { LogMeta } from '@org/shared-ts/lib/logger/logger.types';

import {
	ServerFailure,
	throwServerFailure,
	throwServerFailurePayload,
} from './server-failure';
import { serverFailureAdapter } from './server-failure-adapter';

const catchThrown = (run: () => void): Error | undefined => {
	try {
		run();
	} catch (error) {
		return error instanceof Error ? error : undefined;
	}
	return undefined;
};

describe('ServerFailure', () => {
	test('is a real Error with a stack trace and the wire-shape fields', () => {
		const failure = new ServerFailure({
			responseStatusCode: 401,
			status: 401,
			title: 'Unauthorized',
			detail: 'missing session token',
		});

		expect(failure).toBeInstanceOf(Error);
		expect(failure.stack).toBeDefined();
		expect(failure.status).toBe(401);
		expect(failure.responseStatusCode).toBe(401);
		expect(failure.detail).toBe('missing session token');
	});

	test('toApiFailure reads it the same way it read the old plain-object throw', () => {
		const thrown = catchThrown(() =>
			throwServerFailurePayload({
				responseStatusCode: 403,
				status: 403,
				title: 'Forbidden',
				detail: 'user has no accessible scope',
			}),
		);

		expect(toApiFailure(thrown)).toMatchObject({
			kind: 'problem',
			status: 403,
			detail: 'user has no accessible scope',
		});
	});
});

describe('an unknown failure', () => {
	test('sends the browser no internal text, and the log line keeps the same correlation id', () => {
		const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
		const raw = 'connect ECONNREFUSED internal-db.corp.local:5432';

		const thrown = catchThrown(() =>
			throwServerFailure(new Error(raw), 'fallback'),
		);
		const serialized = serverFailureAdapter.toSerializable(
			thrown as ServerFailure,
		);
		const meta = logged.mock.calls[0]?.[1] as LogMeta;
		const written = redactMeta(meta);
		logged.mockRestore();

		expect(JSON.stringify(serialized)).not.toContain('internal-db');
		expect(serialized.detail).toBe('An unexpected error occurred');
		expect(serialized.traceId).toMatch(/^front-[0-9a-f-]{36}$/);
		expect(written.traceId).toBe(serialized.traceId);
		expect(JSON.stringify(written)).toContain('internal-db');
	});
});
