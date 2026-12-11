import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';

// Reliable Chromium install for the e2e lanes (#2800).
//
// `playwright install chromium --with-deps` runs `apt-get update` + `apt-get
// install` on every job, even on a browser-cache hit. On the ubuntu-26.04
// hosted image the Ubuntu archive lists were intermittently absent after the
// update (only packages.microsoft.com answered), so the install died with
// `E: Unable to locate package fonts-unifont ...` (exit 100) before any test.
//
// So the apt step is taken off the hot path: the browser download (cached,
// retried) is separate from the system libraries, and `install-deps` runs only
// when the downloaded Chromium really has an unresolved shared library, with a
// bounded retry.

export type Run = (args: string[]) => number;

export const INSTALL_ATTEMPTS = 3;
export const BACKOFF_SECONDS = [5, 15] as const;

/** Chromium executables Playwright unpacks (full build and headless shell). */
export const chromiumBinaries = (cacheDir: string): string[] => {
	if (!existsSync(cacheDir)) {
		return [];
	}
	const found: string[] = [];
	for (const entry of readdirSync(cacheDir)) {
		const root = path.join(cacheDir, entry);
		if (/^chromium-\d+$/.test(entry)) {
			for (const sub of readdirSync(root)) {
				found.push(path.join(root, sub, 'chrome'));
			}
		} else if (/^chromium_headless_shell-\d+$/.test(entry)) {
			for (const sub of readdirSync(root)) {
				found.push(path.join(root, sub, 'chrome-headless-shell'));
			}
		}
	}
	return found.filter((file) => existsSync(file));
};

/** Pure: shared libraries `ldd` reports as unresolved. */
export const missingLibraries = (lddOutput: string): string[] =>
	lddOutput
		.split('\n')
		.filter((line) => line.includes('not found'))
		.map((line) => line.split('=>')[0]?.trim() ?? line.trim());

const defaultCacheDir = (): string =>
	process.env.PLAYWRIGHT_BROWSERS_PATH ??
	path.join(os.homedir(), '.cache', 'ms-playwright');

const lddMissing = (binary: string): string[] => {
	const result = spawnSync('ldd', [binary], { encoding: 'utf8' });
	return missingLibraries(`${result.stdout}${result.stderr}`);
};

/** True when no known Chromium binary has an unresolved shared library. */
export const systemLibsPresent = (
	cacheDir: string,
	missingFor: (binary: string) => string[] = lddMissing,
): boolean => {
	const binaries = chromiumBinaries(cacheDir);
	return (
		binaries.length > 0 &&
		binaries.every((binary) => missingFor(binary).length === 0)
	);
};

export const withRetry = (
	label: string,
	attempt: () => number,
	sleep: (seconds: number) => void,
): number => {
	let status = 1;
	for (let n = 1; n <= INSTALL_ATTEMPTS; n += 1) {
		status = attempt();
		if (status === 0) {
			return 0;
		}
		console.error(
			`${label}: attempt ${n}/${INSTALL_ATTEMPTS} failed (${status})`,
		);
		const wait = BACKOFF_SECONDS[n - 1];
		if (n < INSTALL_ATTEMPTS && wait !== undefined) {
			sleep(wait);
		}
	}
	return status;
};

export const installChromium = (
	run: Run,
	options: {
		libsPresent: () => boolean;
		sleep: (seconds: number) => void;
	},
): number => {
	const browser = withRetry(
		'playwright install chromium',
		() => run(['install', 'chromium']),
		options.sleep,
	);
	if (browser !== 0) {
		return browser;
	}
	if (options.libsPresent()) {
		console.log('chromium shared libraries already present, skipping apt');
		return 0;
	}
	return withRetry(
		'playwright install-deps chromium',
		() => run(['install-deps', 'chromium']),
		options.sleep,
	);
};

const runPlaywright: Run = (args) =>
	spawnSync('pnpm', ['--filter', 'front', 'exec', 'playwright', ...args], {
		stdio: 'inherit',
	}).status ?? 1;

const sleepSeconds = (seconds: number) => {
	spawnSync('sleep', [String(seconds)]);
};

export const installPlaywrightChromium = (): number =>
	installChromium(runPlaywright, {
		libsPresent: () => systemLibsPresent(defaultCacheDir()),
		sleep: sleepSeconds,
	});

if (isDirectRun(import.meta.url)) {
	process.exit(installPlaywrightChromium());
}
