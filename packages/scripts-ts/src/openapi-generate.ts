/**
 * Cross-platform entry for `pnpm openapi:generate` (#2561).
 *
 * Builds the API once, then runs the just-built assembly's `openapi:generate` verb. The
 * build is told not to regenerate the document itself, so this command writes it exactly
 * once and without the old `dotnet run` cost (which built the host again).
 *
 * The package script used to spell the opt-in as a POSIX shell assignment
 * (`PUBLYAPP_OPENAPI_GENERATE=1 dotnet run ...`). pnpm runs package scripts through
 * cmd.exe on Windows, where that prefix is an unknown command, so generation never
 * started. Setting the variable in the child environment instead keeps the same
 * hard-gated command on every platform.
 *
 * Stdio is inherited and every child's exit code becomes this process's exit code, so
 * `just generate-client` and the CI drift gate fail exactly as before.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const apiProject = 'apps/api/PublyApp.Api.csproj';
const documentPath = join(repoRoot, 'apps', 'api', 'openapi.json');

const run = (
	command: string,
	args: string[],
	env: NodeJS.ProcessEnv = {},
): void => {
	const result = spawnSync(command, args, {
		cwd: repoRoot,
		env: { ...process.env, ...env },
		stdio: 'inherit',
	});

	if (result.error !== undefined) {
		console.error(result.error);
		process.exit(1);
	}
	if (result.status !== 0) {
		process.exit(result.status ?? 1);
	}
};

// The build's own generation target is disabled here: this command runs the assembly
// itself below, and letting both run would serialize the same document twice.
run('dotnet', ['build', apiProject, '-property:PublyAppGenerateOpenApi=false']);

const targetPath = spawnSync(
	'dotnet',
	['msbuild', apiProject, '-getProperty:TargetPath'],
	{ cwd: repoRoot, encoding: 'utf8' },
);

if (targetPath.error !== undefined) {
	console.error(targetPath.error);
	process.exit(1);
}
if (targetPath.status !== 0) {
	console.error(targetPath.stderr);
	process.exit(targetPath.status ?? 1);
}

run('dotnet', [targetPath.stdout.trim(), 'openapi:generate', documentPath], {
	PUBLYAPP_OPENAPI_GENERATE: '1',
});
