import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Canonical absolute path: the real path when it exists, else the resolved one. */
const canonicalisePath = (value: string): string => {
	const absolute = resolve(value);
	try {
		return realpathSync.native(absolute);
	} catch {
		return absolute;
	}
};

/**
 * Pure entry-point test: both paths are canonicalised and compared, case-folded
 * only on Windows. The platform and canonicaliser are parameters so a test can
 * exercise a symlinked entry path and Windows casing without either environment.
 */
export const isDirectRunOn = (
	modulePath: string,
	entryPoint: string | undefined,
	platform: NodeJS.Platform,
	canonicalise: (value: string) => string,
): boolean => {
	if (entryPoint === undefined) {
		return false;
	}

	const moduleCanonical = canonicalise(modulePath);
	const entryCanonical = canonicalise(entryPoint);

	if (platform === 'win32') {
		return moduleCanonical.toLowerCase() === entryCanonical.toLowerCase();
	}
	return moduleCanonical === entryCanonical;
};

/**
 * True when `moduleUrl` is the process entry point (`argv[1]`), false when the
 * module is imported — by a test, another script, or the runtime.
 */
export const isDirectRun = (moduleUrl: string | URL): boolean =>
	isDirectRunOn(
		fileURLToPath(moduleUrl),
		process.argv[1],
		process.platform,
		canonicalisePath,
	);
