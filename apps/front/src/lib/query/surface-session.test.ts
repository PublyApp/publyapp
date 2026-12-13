import { describe, expect, test } from 'vitest';

import { authSurfaceApi } from './surface-session';

describe('authSurfaceApi.surfaceRedirectCode', () => {
	test.each(['staff', 'tenant', 'other'] as const)(
		'keys one entry per surface (%s), never per pathname',
		(surface) => {
			expect(authSurfaceApi.surfaceRedirectCode.getKey(surface)).toEqual([
				'front',
				'auth',
				'surfaceRedirectCode',
				surface,
			]);
		},
	);
});
