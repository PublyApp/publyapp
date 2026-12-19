import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, createWriteStream, mkdirSync } from 'node:fs';
import process from 'node:process';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

import { isDirectRun } from './is-direct-run.ts';

// Builds the e2e compose stack's images and publishes them: push to GHCR on a
// same-repo run, or save them as tarballs for the fork upload artifact.
//
// Formerly the `run:` block of ci.yml::e2e-build::Build and push e2e images:
// a `compose_files` array, an `if` adding the fork overlay, an `if/else` between
// `docker compose push` and a `for service … docker save | gzip` loop
// (docs/guides/languages.md: logic, so it is a script).

const baseCompose = 'apps/front/docker-compose.test.yml';
const forkOverlay = 'apps/front/docker-compose.fork-overlay.yml';
const noCacheExportOverlay = 'apps/front/docker-compose.no-cache-export.yml';
const artifactDirectory = '/tmp/e2e-images';

/** Services whose images the e2e jobs pull or load. */
export const IMAGE_SERVICES = ['migrate', 'api', 'request-counter', 'front'];

/**
 * Whether this ci.yml run writes the GHA layer cache. Only an uncertified push
 * does, which is rare: the regular writer of the develop scope every ref reads
 * is trivy-weekly.yml, once a week, for api, migrate and front. No regular run
 * writes the small request-counter scope. A merge-queue scope has no later
 * reader, and a pull request usually pays more to export than its next push
 * gets back (#2710).
 */
export const exportsLayerCache = (eventName: string | undefined): boolean =>
	eventName === 'push';

/** The `-f …` arguments `docker compose` gets for this run. */
export const composeFileArgs = (
	fork: boolean,
	exportCache = true,
): string[] => [
	'-f',
	baseCompose,
	...(fork ? ['-f', forkOverlay] : []),
	...(exportCache ? [] : ['-f', noCacheExportOverlay]),
];

/** The GHCR reference for one service, matching the compose file's naming. */
export const imageReference = (
	namespace: string,
	tag: string,
	service: string,
): string => `${namespace}-${service}:${tag}`;

const requiredEnvironment = (name: string): string => {
	const value = process.env[name];

	if (value === undefined || value === '') {
		throw new Error(
			`${name} is not set — the e2e image build cannot name its images.`,
		);
	}

	return value;
};

const dockerCompose = (composeFiles: string[], args: string[]) => {
	const result = spawnSync('docker', ['compose', ...composeFiles, ...args], {
		stdio: 'inherit',
	});

	if (result.status !== 0) {
		process.exit(result.status ?? 1);
	}
};

const saveImage = async (reference: string, target: string) => {
	const docker = spawn('docker', ['save', reference], {
		stdio: ['ignore', 'pipe', 'inherit'],
	});
	const exit = new Promise<number>((resolve) => {
		docker.on('close', (code) => resolve(code ?? 1));
	});

	await pipeline(docker.stdout, createGzip(), createWriteStream(target));

	const code = await exit;

	if (code !== 0) {
		throw new Error(`docker save ${reference} failed with exit ${code}`);
	}
};

/**
 * The repository part of a reference. Docker records `RepoDigests` without the
 * tag (`repo@sha256:…`), while the reference names the tag it was pushed as.
 */
const repositoryOf = (reference: string): string =>
	reference.replace(/:[^/:]*$/, '');

/** The digest this push returned; never a later lookup of a mutable tag. */
export const pushedDigest = (
	reference: string,
	repoDigests: string,
): string | undefined => {
	const repository = repositoryOf(reference);
	const match = repoDigests
		.split('\n')
		.map((entry) => entry.trim())
		.find((entry) => entry.startsWith(`${repository}@`));
	const digest = match?.slice(repository.length + 1);
	if (digest !== undefined && /^sha256:[0-9a-f]{64}$/.test(digest)) {
		return digest;
	}
	return undefined;
};

const run = async () => {
	if (process.env.E2E_REUSE === 'true') {
		// decide verified and pulled all four; this step does not rebuild them.
		console.log(
			'reuse: every verified tree image is pulled — skipping the build',
		);
		return;
	}
	const fork = process.env.E2E_FORK === 'true';
	const namespace = requiredEnvironment('E2E_IMAGE_NS');
	const tag = requiredEnvironment('E2E_IMAGE_TAG');
	const composeFiles = composeFileArgs(
		fork,
		exportsLayerCache(process.env.GITHUB_EVENT_NAME),
	);

	dockerCompose(composeFiles, ['build']);

	if (!fork) {
		dockerCompose(['-f', baseCompose], ['push', ...IMAGE_SERVICES]);
		const digests: Record<string, string> = {};
		for (const service of IMAGE_SERVICES) {
			const reference = imageReference(namespace, tag, service);
			const digest = pushedDigest(
				reference,
				spawnSync(
					'docker',
					[
						'image',
						'inspect',
						'--format',
						'{{range .RepoDigests}}{{println .}}{{end}}',
						reference,
					],
					{ encoding: 'utf8' },
				).stdout,
			);
			if (digest === undefined) {
				throw new Error(`cannot resolve the pushed digest of ${reference}`);
			}
			digests[service] = digest;
		}
		appendFileSync(
			process.env.GITHUB_OUTPUT ?? '/dev/null',
			`digests=${JSON.stringify(digests)}\n`,
		);

		return;
	}

	mkdirSync(artifactDirectory, { recursive: true });

	for (const service of IMAGE_SERVICES) {
		await saveImage(
			imageReference(namespace, tag, service),
			`${artifactDirectory}/${service}.tar.gz`,
		);
	}
};

if (isDirectRun(import.meta.url)) {
	await run();
}
