import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import process from 'node:process';

import {
	IMAGE_BUILDS,
	NotKeyable,
	type FileReader,
	type TreeListing,
	inputsKey,
	INPUTS_TAG_PREFIX,
	inputsTag,
} from './ci-e2e-image-inputs.ts';
import { IMAGE_SERVICES, imageReference } from './ci-e2e-images.ts';
import { isDirectRun } from './is-direct-run.ts';

export const TREE_TAG_PREFIX = 'tree-';
const DIGEST = /^sha256:[0-9a-f]{64}$/;
export type CommandResult = { status: number; stdout: string; stderr: string };
export type Run = (command: string, args: string[]) => CommandResult;

export const execRun: Run = (command, args) => {
	const result = spawnSync(command, args, {
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
	});
	return {
		status: result.status ?? 1,
		stdout: result.stdout ?? '',
		stderr: result.stderr ?? '',
	};
};

export const registryDigest = (
	reference: string,
	run: Run,
): string | undefined => {
	const result = run('docker', [
		'buildx',
		'imagetools',
		'inspect',
		reference,
		'--format',
		'{{.Manifest.Digest}}',
	]);
	const digest = result.status === 0 ? result.stdout.trim() : '';
	if (DIGEST.test(digest)) {
		return digest;
	}
	return undefined;
};

/**
 * Only the OIDC certificate is unmanipulable; the SLSA predicate (and its
 * `gitCommit`) is user-controllable, so the jq selector never reads it.
 */
const CERTIFICATE_JQ =
	'[.[] | .verificationResult.signature.certificate.sourceRepositoryDigest] | unique';

export const certificateSourceCommits = (stdout: string): string[] => {
	try {
		const commits = JSON.parse(stdout) as unknown;
		if (!Array.isArray(commits)) {
			return [];
		}
		return commits.filter(
			(commit): commit is string => typeof commit === 'string',
		);
	} catch {
		return [];
	}
};

/**
 * Trees of the commits the image's OIDC certificate names, or `undefined`
 * when the attestation does not verify (fail closed).
 */
export const certifiedTrees = (
	reference: string,
	digest: string,
	repository: string,
	run: Run,
): string[] | undefined => {
	const verify = run('gh', [
		'attestation',
		'verify',
		`oci://${reference}@${digest}`,
		'--repo',
		repository,
		'--signer-workflow',
		`${repository}/.github/workflows/ci.yml`,
		'--format',
		'json',
		'--jq',
		CERTIFICATE_JQ,
	]);
	if (verify.status !== 0) {
		return undefined;
	}
	return certificateSourceCommits(verify.stdout).map((commit) =>
		run('gh', [
			'api',
			`repos/${repository}/git/commits/${commit}`,
			'--jq',
			'.tree.sha',
		]).stdout.trim(),
	);
};

export const imageTrusted = (
	reference: string,
	digest: string,
	repository: string,
	tree: string,
	run: Run,
): boolean =>
	certifiedTrees(reference, digest, repository, run)?.includes(tree) ?? false;

/** Tracked files of a tree: local `git ls-tree`, or GitHub's recursive tree. */
export type TreeSource = (tree: string) => TreeListing | undefined;

const SKIPPED_TYPES = new Set(['tree']);

export const githubTreeSource =
	(repository: string, run: Run): TreeSource =>
	(tree) => {
		const response = run('gh', [
			'api',
			`repos/${repository}/git/trees/${tree}?recursive=1`,
			'--jq',
			'{truncated, entries: [.tree[] | [.type, .mode, .sha, .path]]}',
		]);
		if (response.status !== 0) {
			return undefined;
		}
		try {
			const parsed = JSON.parse(response.stdout) as {
				truncated: boolean;
				entries: [string, string, string, string][];
			};
			if (parsed.truncated) {
				return undefined;
			}
			return new Map(
				parsed.entries
					.filter(([type]) => !SKIPPED_TYPES.has(type))
					.map(([, mode, sha, path]) => [path, { mode, sha }]),
			);
		} catch {
			return undefined;
		}
	};

/** `git ls-tree -r -z <tree>` of the checked-out repository. */
export const localTreeSource =
	(run: Run): TreeSource =>
	(tree) => {
		const response = run('git', ['ls-tree', '-r', '-z', '--full-tree', tree]);
		if (response.status !== 0) {
			return undefined;
		}
		const listing = new Map<string, { mode: string; sha: string }>();
		for (const record of response.stdout.split('\0').filter(Boolean)) {
			const [meta = '', path = ''] = record.split('\t');
			const [mode = '', , sha = ''] = meta.split(' ');
			listing.set(path, { mode, sha });
		}
		return listing;
	};

/**
 * Blob text from the local checkout. Used for BOTH trees: the key hashes the
 * Dockerfile, ignore file and compose file blobs, so a certified tree whose
 * copies differ from ours can never produce an equal key.
 */
export const localBlobReader =
	(listing: TreeListing, run: Run): FileReader =>
	(path) => {
		const entry = listing.get(path);
		const blob = entry && run('git', ['cat-file', 'blob', entry.sha]);
		return blob && blob.status === 0 ? blob.stdout : undefined;
	};

type ImageService = (typeof IMAGE_SERVICES)[number];
export type ImageDigests = Partial<Record<ImageService, string>>;
const noDigests: ImageDigests = {};
const miss = (reason: string, inputTags: InputTags = {}) => ({
	reuse: false,
	digests: noDigests,
	inputTags,
	reason,
});

export type InputTags = Partial<Record<ImageService, string>>;

/** What the content key needs: our listing, a blob reader, certified trees. */
export type Keying = {
	local: TreeListing;
	read: FileReader;
	remote: TreeSource;
};

const keyFor = (service: string, keying: Keying, listing: TreeListing) => {
	const build = IMAGE_BUILDS.find((candidate) => candidate.service === service);
	if (build === undefined) {
		return undefined;
	}
	try {
		return inputsKey(build, listing, keying.read);
	} catch (error) {
		if (error instanceof NotKeyable) {
			return undefined;
		}
		throw error;
	}
};

/**
 * Specification check: does the certified tree hold byte-identical build
 * inputs for this service? Any doubt (no key, no listing) is "no".
 */
const sameInputs = (
	service: string,
	key: string | undefined,
	certified: string,
	keying: Keying | undefined,
	listings: Map<string, TreeListing | undefined>,
): boolean => {
	if (key === undefined || keying === undefined) {
		return false;
	}
	if (!listings.has(certified)) {
		listings.set(certified, keying.remote(certified));
	}
	const listing = listings.get(certified);
	return listing !== undefined && keyFor(service, keying, listing) === key;
};

export const decideImageReuse = (
	namespace: string,
	tag: string,
	tree: string,
	fork: boolean,
	repository: string,
	run: Run,
	keying?: Keying,
) => {
	if (fork) {
		return miss('build: fork images travel as artifacts, never through GHCR');
	}
	const digests: ImageDigests = {};
	const inputTags: InputTags = {};
	const listings = new Map<string, TreeListing | undefined>();
	for (const service of IMAGE_SERVICES) {
		const key = keying && keyFor(service, keying, keying.local);
		if (key !== undefined) {
			inputTags[service] = inputsTag(key);
		}
	}
	for (const service of IMAGE_SERVICES) {
		const key = inputTags[service]?.slice(INPUTS_TAG_PREFIX.length);
		const candidates = [inputTags[service], tag].filter(
			(candidate): candidate is string => candidate !== undefined,
		);
		const found = candidates
			.map((candidate) => imageReference(namespace, candidate, service))
			.map((reference) => ({
				reference,
				digest: registryDigest(reference, run),
			}))
			.find(
				(candidate) =>
					candidate.digest !== undefined &&
					certifiedTrees(
						candidate.reference,
						candidate.digest,
						repository,
						run,
					)?.some(
						(certified) =>
							certified === tree ||
							sameInputs(service, key, certified, keying, listings),
					),
			);
		if (found?.digest === undefined) {
			return miss(
				`build: no ${service} image is attested to tree ${tree} or to byte-identical build inputs — building rather than reusing an unverified image`,
				inputTags,
			);
		}
		digests[service] = found.digest;
	}
	return {
		reuse: true,
		digests,
		inputTags,
		reason: `reuse: all ${IMAGE_SERVICES.length} images are attested to tree ${tree} or to identical build inputs — skipping the build`,
	};
};

const required = (name: string): string => {
	const value = process.env[name];
	if (!value) {
		throw new Error(`${name} is not set — the e2e image trust step needs it.`);
	}
	return value;
};

const writeOutput = (name: string, value: string) => {
	const output = process.env.GITHUB_OUTPUT;
	if (!output) {
		throw new Error('GITHUB_OUTPUT is not set — the decision goes nowhere.');
	}
	appendFileSync(output, `${name}=${value}\n`);
};

const pin = (reference: string, digest: string, run: Run): boolean =>
	run('docker', ['pull', `${reference}@${digest}`]).status === 0 &&
	run('docker', ['tag', `${reference}@${digest}`, reference]).status === 0;

export const pullVerifiedImages = (
	namespace: string,
	tag: string,
	digests: ImageDigests,
	run: Run,
): boolean =>
	IMAGE_SERVICES.every((service) =>
		pin(imageReference(namespace, tag, service), digests[service] ?? '', run),
	);

const currentKeying = (repository: string, run: Run): Keying | undefined => {
	const local = localTreeSource(run)('HEAD');
	return (
		local && {
			local,
			read: localBlobReader(local, run),
			remote: githubTreeSource(repository, run),
		}
	);
};

const main = (run: Run) => {
	const command = process.argv[2];
	const namespace = required('E2E_IMAGE_NS');
	const tag = required('E2E_IMAGE_TAG');
	if (!tag.startsWith(TREE_TAG_PREFIX)) {
		throw new Error(`E2E_IMAGE_TAG ${tag} is not a ${TREE_TAG_PREFIX} tag`);
	}
	if (command === 'decide') {
		const decision = decideImageReuse(
			namespace,
			tag,
			tag.slice(TREE_TAG_PREFIX.length),
			process.env.E2E_FORK === 'true',
			required('GITHUB_REPOSITORY'),
			run,
			currentKeying(required('GITHUB_REPOSITORY'), run),
		);
		console.log(decision.reason);
		writeOutput('input_tags', JSON.stringify(decision.inputTags));
		if (
			decision.reuse &&
			!pullVerifiedImages(namespace, tag, decision.digests, run)
		) {
			console.log(
				'build: a verified image could not be pulled — rebuilding instead of reusing a partial stack',
			);
			writeOutput('reuse', 'false');
			writeOutput('digests', '{}');
			return;
		}
		writeOutput('reuse', String(decision.reuse));
		writeOutput('digests', JSON.stringify(decision.digests));
		return;
	}
	if (command === 'pull') {
		const digests = JSON.parse(required('E2E_IMAGE_DIGESTS')) as ImageDigests;
		for (const service of IMAGE_SERVICES) {
			const digest = digests[service] ?? '';
			const reference = imageReference(namespace, tag, service);
			if (!DIGEST.test(digest) || !pin(reference, digest, run)) {
				throw new Error(`cannot pull verified ${reference}@${digest}`);
			}
		}
		return;
	}
	throw new Error('usage: ci-e2e-image-trust.ts <decide|pull>');
};

if (isDirectRun(import.meta.url)) {
	main(execRun);
}
