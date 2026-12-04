import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute monorepo root, resolved from this module's own URL (cwd-independent). */
export const repoRoot = (): string =>
	resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
