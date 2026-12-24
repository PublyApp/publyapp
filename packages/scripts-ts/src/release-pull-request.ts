// The one release pull request (issue #2927): `changesets/action` opens it from
// this branch, in this repository. A fork can push the same branch name, so the
// repository is matched exactly too.

const RELEASE_HEAD_REF = 'changeset-release/develop';

export const isReleasePullRequest = (input: {
	readonly headRef: string;
	readonly headRepo: string;
	readonly repository: string;
}): boolean =>
	input.repository !== '' &&
	input.headRef === RELEASE_HEAD_REF &&
	input.headRepo === input.repository;
