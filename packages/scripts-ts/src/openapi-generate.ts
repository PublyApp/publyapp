/**
 * Cross-platform entry for `pnpm openapi:generate` (#2561): build the API, then run the
 * just-built assembly's verb. The opt-in goes in the child environment (pnpm uses cmd.exe
 * on Windows); inherited stdio keeps child exit codes authoritative.
 */
import { join } from 'node:path';
import process from 'node:process';

import { runCommand } from './command-runner.ts';
import { repoRoot } from './repo-root.ts';

const root = repoRoot();
const apiProject = 'apps/api/PublyApp.Api.csproj';
const documentPath = join(root, 'apps', 'api', 'openapi.json');

const runOrExit = (
	command: string,
	args: readonly string[],
	options: { capture?: boolean; env?: NodeJS.ProcessEnv } = {},
) => {
	const result = runCommand(command, args, { cwd: root, ...options });
	if (result.error !== undefined) {
		console.error(result.error);
		process.exit(1);
	}
	if (result.status !== 0) {
		console.error(result.stderr);
		process.exit(result.status ?? 1);
	}
	return result;
};

runOrExit('dotnet', [
	'build',
	apiProject,
	'-property:PublyAppGenerateOpenApi=false',
]);

const target = runOrExit(
	'dotnet',
	['msbuild', apiProject, '-getProperty:TargetPath'],
	{ capture: true },
);
runOrExit('dotnet', [target.stdout.trim(), 'openapi:generate', documentPath], {
	env: { PUBLYAPP_OPENAPI_GENERATE: '1' },
});
