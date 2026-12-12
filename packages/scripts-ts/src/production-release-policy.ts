// The pure rules of a production release (issue #2821): which value is a
// release, which images it needs, and how `dokploy.yml` is pinned to it. No
// git, no registry here: those are the adapters in `deploy-production.ts`.

/** The GHCR root `deploy-images.yml` publishes under (lowercased owner). */
export const IMAGE_ROOT = 'ghcr.io/publyapp/publyapp';

/** The three images every release publishes; the worker reuses `api`. */
export const RELEASE_IMAGES = ['api', 'migrate', 'front'] as const;

/** The compose file Dokploy reads, at the repository root. */
export const COMPOSE_FILE = 'dokploy.yml';

/** The placeholder the compose file carries on develop. */
export const RELEASE_TAG_PLACEHOLDER = '${RELEASE_TAG}';

const FULL_SHA = /^[0-9a-f]{40}$/;

/**
 * A release is a full commit SHA: the immutable tag `deploy-images.yml` gives
 * the three images (design §3.4, F14). A short SHA or a branch name is refused,
 * because GHCR has no image under it.
 */
export const parseReleaseSha = (value: string | undefined): string => {
	const sha = (value ?? '').trim().toLowerCase();

	if (!FULL_SHA.test(sha)) {
		throw new Error(
			`"${value ?? ''}" is not a full 40-character commit SHA: pass the develop commit to deploy.`,
		);
	}

	return sha;
};

/** The image references a release needs, one per published image. */
export const releaseImageRefs = (sha: string): string[] =>
	RELEASE_IMAGES.map((image) => `${IMAGE_ROOT}/${image}:${sha}`);

/**
 * The compose file with every `${RELEASE_TAG}` replaced by the release SHA, so
 * Dokploy starts exactly these images whatever its own variables say. A file
 * with no placeholder, or one that still names RELEASE_TAG another way, is
 * refused: pinning it would deploy something other than the release.
 */
export const pinReleaseTag = (compose: string, sha: string): string => {
	if (!compose.includes(RELEASE_TAG_PLACEHOLDER)) {
		throw new Error(
			`${COMPOSE_FILE} has no ${RELEASE_TAG_PLACEHOLDER}: nothing ties its images to the release.`,
		);
	}

	const pinned = compose.replaceAll(RELEASE_TAG_PLACEHOLDER, sha);

	if (pinned.includes('RELEASE_TAG')) {
		throw new Error(
			`${COMPOSE_FILE} still names RELEASE_TAG outside the ${RELEASE_TAG_PLACEHOLDER} form; write it as ${RELEASE_TAG_PLACEHOLDER}.`,
		);
	}

	return pinned;
};

/** The message of the commit that puts a release on the production branch. */
export const releaseCommitMessage = (sha: string): string =>
	`deploy ${sha}\n\nWritten by the deploy production workflow (#2821): ${COMPOSE_FILE} from develop at this commit, with ${RELEASE_TAG_PLACEHOLDER} pinned to it.\n`;
