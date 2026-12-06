import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Writes `contents` at `relativePath` under `rootDir`, creating parent
 * directories. Guard specs use it to build throwaway fixture trees; the
 * default empty body covers a file that only needs to exist.
 */
export const writeFixtureFile = async (
	rootDir: string,
	relativePath: string,
	contents = '',
): Promise<void> => {
	const absolutePath = path.join(rootDir, relativePath);
	await mkdir(path.dirname(absolutePath), { recursive: true });
	await writeFile(absolutePath, contents);
};
