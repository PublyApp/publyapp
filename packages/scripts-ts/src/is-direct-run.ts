import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * True when `moduleUrl` is the process entry point (`argv[1]`), false when the
 * module is imported — by a test, another script, or the runtime.
 */
export const isDirectRun = (moduleUrl: string | URL): boolean => {
	const entryPoint = process.argv[1];
	if (entryPoint === undefined) {
		return false;
	}

	return resolve(entryPoint) === fileURLToPath(moduleUrl);
};
