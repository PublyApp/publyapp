import { createHash } from 'node:crypto';
import { posix } from 'node:path';

// Content key of one e2e image: a hash of every tracked file its Dockerfile
// can read, plus the Dockerfile, its ignore file, the compose file that holds
// the build arguments and the base-image digests. It is derived from the
// Dockerfile's own COPY/ADD/FROM lines, never from a hand-kept path list.
//
// Pattern: Specification. `buildInputs` turns a Dockerfile (plus its
// `.dockerignore`) into the set of paths the build may read; `inputsKey` is
// the value that set hashes to. Anything the parser cannot prove it reads
// (bind mounts, remote ADD, unpinned bases, a COPY matching nothing) throws
// `NotKeyable`, and every caller reads that as "build, do not reuse".

/** One tracked file: git file mode and blob sha. */
export type TreeEntry = { mode: string; sha: string };
/** Every tracked file of a tree, by repository-relative path. */
export type TreeListing = ReadonlyMap<string, TreeEntry>;

export type ImageBuild = {
	service: string;
	/** Build context directory, repository-relative ('.' = the root). */
	context: string;
	dockerfile: string;
};

/** The compose file that carries every image's build args and target. */
export const COMPOSE_FILE = 'apps/front/docker-compose.test.yml';

/** Mirrors the `build:` blocks of COMPOSE_FILE (a test keeps them in step). */
export const IMAGE_BUILDS: readonly ImageBuild[] = [
	{ service: 'migrate', context: '.', dockerfile: 'apps/api/Dockerfile' },
	{ service: 'api', context: '.', dockerfile: 'apps/api/Dockerfile' },
	{
		service: 'request-counter',
		context: 'apps/front/deploy/request-counter',
		dockerfile: 'apps/front/deploy/request-counter/Dockerfile',
	},
	{ service: 'front', context: '.', dockerfile: 'apps/front/Dockerfile' },
];

const KEY_VERSION = 'e2e-image-inputs/v1';

export class NotKeyable extends Error {}

const DIGEST_PINNED = /@sha256:[0-9a-f]{64}$/;

type DockerfileFacts = { sources: string[] };

/** Instructions joined over `\` continuations, comments removed. */
const instructions = (dockerfile: string): string[] => {
	const joined: string[] = [];
	let pending = '';
	for (const raw of dockerfile.split('\n')) {
		const line = raw.trim();
		if (pending === '' && (line === '' || line.startsWith('#'))) {
			continue;
		}
		if (line.startsWith('#')) {
			continue;
		}
		if (line.endsWith('\\')) {
			pending += `${line.slice(0, -1)} `;
			continue;
		}
		joined.push(`${pending}${line}`.trim());
		pending = '';
	}
	if (pending !== '') {
		joined.push(pending.trim());
	}
	return joined;
};

const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);

const checkBase = (tokens: string[], stages: Set<string>) => {
	const reference = tokens.find((token) => !token.startsWith('--')) ?? '';
	const alias = tokens.findIndex((token) => token.toUpperCase() === 'AS');
	if (alias > 0 && tokens[alias + 1] !== undefined) {
		stages.add(tokens[alias + 1].toLowerCase());
	}
	if (reference === 'scratch' || stages.has(reference.toLowerCase())) {
		return;
	}
	if (reference.includes('$') || !DIGEST_PINNED.test(reference)) {
		throw new NotKeyable(`base image ${reference} is not pinned by digest`);
	}
};

const copySources = (rest: string): string[] => {
	if (rest.includes('<<')) {
		throw new NotKeyable('a heredoc COPY cannot be keyed');
	}
	const args = words(rest).filter((token) => !token.startsWith('--'));
	const listed = rest.trimStart().startsWith('[')
		? (JSON.parse(rest.slice(rest.indexOf('['))) as string[])
		: args;
	return listed.slice(0, -1);
};

/** Context paths named by COPY/ADD, and the proof every FROM is pinned. */
export const parseDockerfile = (dockerfile: string): DockerfileFacts => {
	const stages = new Set<string>();
	const sources: string[] = [];
	for (const instruction of instructions(dockerfile)) {
		const [keyword = '', ...rest] = words(instruction);
		const verb = keyword.toUpperCase();
		const body = instruction.slice(keyword.length);
		if (verb === 'FROM') {
			checkBase(rest, stages);
		} else if (verb === 'COPY' || verb === 'ADD') {
			if (rest.some((token) => token.startsWith('--from='))) {
				continue;
			}
			const found = copySources(body);
			if (
				verb === 'ADD' &&
				found.some((source) => /^[a-z]+:\/\//.test(source))
			) {
				throw new NotKeyable('ADD of a remote source cannot be keyed');
			}
			sources.push(...found);
		} else if (
			verb === 'RUN' &&
			/--mount=[^ ]*type=(bind|secret|ssh)/.test(body)
		) {
			throw new NotKeyable('a RUN mount reads outside the COPY lines');
		}
	}
	return { sources };
};

const escapeRegex = (text: string): string =>
	text.replace(/[.+^${}()|\\]/g, '\\$&');

/** Go-style glob (`*` stays in a segment, `**` crosses them) as a RegExp. */
const globRegex = (pattern: string): RegExp => {
	if (/[[\]\\]/.test(pattern)) {
		throw new NotKeyable(`glob ${pattern} uses syntax the matcher lacks`);
	}
	let source = '';
	for (let index = 0; index < pattern.length; index += 1) {
		const char = pattern[index] ?? '';
		if (char === '*' && pattern[index + 1] === '*') {
			const slash = pattern[index + 2] === '/';
			source += slash ? '(?:.*/)?' : '.*';
			index += slash ? 2 : 1;
		} else if (char === '*') {
			source += '[^/]*';
		} else if (char === '?') {
			source += '[^/]';
		} else {
			source += escapeRegex(char);
		}
	}
	return new RegExp(`^${source}$`);
};

const ancestors = (path: string): string[] => {
	const parts = path.split('/');
	return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
};

/** True when the pattern names the path or one of its parent directories. */
const globCovers = (regex: RegExp, path: string): boolean =>
	ancestors(path).some((candidate) => regex.test(candidate));

export const ignoreMatcher = (
	dockerignore: string,
): ((path: string) => boolean) => {
	const patterns = dockerignore
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '' && !line.startsWith('#'))
		.map((line) => {
			if (line.startsWith('!')) {
				throw new NotKeyable('a .dockerignore exception cannot be keyed');
			}
			return globRegex(line.replace(/^\/+/, '').replace(/\/+$/, ''));
		});
	return (path) => patterns.some((regex) => globCovers(regex, path));
};

const GLOB_CHARS = /[*?[]/;

const sourceMatcher = (context: string, source: string) => {
	const relative = posix.normalize(source);
	const target = relative === '.' ? context : posix.join(context, relative);
	if (GLOB_CHARS.test(source)) {
		const regex = globRegex(target);
		return (path: string) => globCovers(regex, path);
	}
	return (path: string) =>
		target === '.' || path === target || path.startsWith(`${target}/`);
};

const contextRelative = (context: string, path: string): string =>
	context === '.' ? path : path.slice(context.length + 1);

export type FileReader = (path: string) => string | undefined;

/** Paths, from Dockerfile + ignore file, the build may read, sorted. */
export const buildInputs = (
	build: ImageBuild,
	listing: TreeListing,
	read: FileReader,
): string[] => {
	const dockerfile = read(build.dockerfile);
	if (dockerfile === undefined) {
		throw new NotKeyable(`${build.dockerfile} is not tracked`);
	}
	const ignoreFile = [
		`${build.dockerfile}.dockerignore`,
		posix.join(build.context, '.dockerignore'),
	].find((candidate) => listing.has(candidate));
	const ignored = ignoreMatcher(
		ignoreFile === undefined ? '' : (read(ignoreFile) ?? ''),
	);
	const included = new Set<string>(
		[build.dockerfile, COMPOSE_FILE, ignoreFile].filter(
			(path): path is string => path !== undefined,
		),
	);
	for (const source of parseDockerfile(dockerfile).sources) {
		const matches = sourceMatcher(build.context, source);
		const hits = [...listing.keys()].filter(
			(path) =>
				(build.context === '.' || path.startsWith(`${build.context}/`)) &&
				matches(path) &&
				!ignored(contextRelative(build.context, path)),
		);
		if (hits.length === 0) {
			throw new NotKeyable(`COPY ${source} matches no tracked file`);
		}
		for (const hit of hits) {
			included.add(hit);
		}
	}
	for (const path of included) {
		if (!listing.has(path)) {
			throw new NotKeyable(`${path} is not tracked`);
		}
	}
	return [...included].sort();
};

/** Hash of the derived inputs: paths, modes and blob shas, in sorted order. */
export const inputsKey = (
	build: ImageBuild,
	listing: TreeListing,
	read: FileReader,
): string => {
	const lines = buildInputs(build, listing, read).map((path) => {
		const entry = listing.get(path);
		return `${entry?.mode} ${entry?.sha} ${path}`;
	});
	return createHash('sha256')
		.update(
			`${KEY_VERSION}\n${build.service}\n${build.context}\n${lines.join('\n')}\n`,
		)
		.digest('hex');
};

export const INPUTS_TAG_PREFIX = 'inputs-';
export const inputsTag = (key: string): string => `${INPUTS_TAG_PREFIX}${key}`;
