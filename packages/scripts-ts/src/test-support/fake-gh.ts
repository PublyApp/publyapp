import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Runs `fn` with a fake `gh` executable first on PATH. `body` is the whole
 * executable source, so a caller can print one payload or answer several
 * invocations; the temp directory is removed even when `fn` throws.
 */
export const withFakeGh = (body: string, fn: (dir: string) => void): void => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'publyapp-fake-gh-'));
	try {
		const gh = path.join(dir, 'gh');
		writeFileSync(gh, body);
		chmodSync(gh, 0o755);
		fn(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

/** The body of a fake `gh` that prints `payload` and exits 0. */
export const fakeGhPrinting = (payload: string): string =>
	[
		'#!/usr/bin/env node',
		`process.stdout.write(${JSON.stringify(payload)});`,
		'',
	].join('\n');
