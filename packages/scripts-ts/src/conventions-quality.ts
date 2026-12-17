import { createRequire } from 'node:module';
import path from 'node:path';

// @radandevist/conventions 0.5.0's exports map exposes the lint configs and
// package.json only, so its quality modules are no longer importable by
// specifier. The package is exact-pinned: resolve the installed directory
// through the exported package.json and load the modules by absolute path.
// A moved module fails loudly here instead of silently dropping the gate.
const require = createRequire(import.meta.url);
const QUALITY_DIR = path.join(
	path.dirname(require.resolve('@radandevist/conventions/package.json')),
	'dist/quality',
);

const load = <T>(module: string): T =>
	require(path.join(QUALITY_DIR, module)) as T;

export interface QualityConfig {
	zones: {
		name: string;
		include: string[];
		exclude?: string[];
		priority?: number;
		baseline: { complexityPer1k: number; duplicationPer1k: number };
	}[];
	exclude?: string[];
	tests?: string[];
	extensions?: string[];
	tolerancePer1k: number;
	functionCap: number;
	prSizeMaxLines: number;
	exceptions?: { path: string; name: string; reason: string }[];
	ownerApproved?: string[];
}

export const { loadConfig } = load<{
	loadConfig: (root: string, configPath: string) => QualityConfig;
}>('config.js');

export const { classifyPath, isSizeExempt } = load<{
	classifyPath: (
		file: string,
		config: QualityConfig,
	) => { name: string } | null;
	isSizeExempt: (file: string, config: QualityConfig) => boolean;
}>('zones.js');

export const { countSizedLines } = load<{
	countSizedLines: (numstat: string, config: QualityConfig) => number;
}>('checks.js');

export const QUALITY_CLI = path.join(QUALITY_DIR, '../cli.js');
