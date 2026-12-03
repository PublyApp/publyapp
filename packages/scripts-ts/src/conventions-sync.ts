import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Sync the shared architecture rules from the installed
// @radandevist/conventions package into docs/conventions/.
//
// The copied set is explicit on purpose: adding a rule is a deliberate change,
// not a glob that silently picks up whatever the package ships.
export const CONVENTIONS_PACKAGE = '@radandevist/conventions';
export const CONVENTIONS_RULES = [
	'ports-and-adapters',
	'solid',
	'design-patterns',
] as const;

const PACKAGE_DIR = 'node_modules/@radandevist/conventions';
const RULES_DIR = 'rules/architecture';
const DOCS_DIR = 'docs/conventions';

export type ConventionsSyncOptions = {
	rootDir: string;
	check: boolean;
};

export type ConventionsSyncResult = {
	version: string;
	written: string[];
	mismatched: string[];
};

const renderCopy = (version: string, rule: string, body: string): string =>
	`<!-- Verbatim copy of ${CONVENTIONS_PACKAGE} ${version} ${RULES_DIR}/${rule}.md. Do not edit here: change the rule in radandevist/conventions, release, bump the package, then run pnpm conventions:sync. -->\n\n${body}`;

const readPackageVersion = (rootDir: string): string => {
	const packageJsonPath = path.join(rootDir, PACKAGE_DIR, 'package.json');

	if (!existsSync(packageJsonPath)) {
		throw new Error(
			`Cannot sync conventions: ${PACKAGE_DIR}/package.json is missing under ${rootDir}. Run pnpm install so ${CONVENTIONS_PACKAGE} is installed.`,
		);
	}

	const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
		version?: unknown;
	};

	if (typeof packageJson.version !== 'string' || packageJson.version === '') {
		throw new Error(
			`Cannot sync conventions: ${PACKAGE_DIR}/package.json has no version. Reinstall ${CONVENTIONS_PACKAGE}.`,
		);
	}

	return packageJson.version;
};

export const syncConventions = ({
	rootDir,
	check,
}: ConventionsSyncOptions): ConventionsSyncResult => {
	const version = readPackageVersion(rootDir);
	const rulesDir = path.join(rootDir, PACKAGE_DIR, RULES_DIR);
	const docsDir = path.join(rootDir, DOCS_DIR);
	const written: string[] = [];
	const mismatched: string[] = [];

	for (const rule of CONVENTIONS_RULES) {
		const sourcePath = path.join(rulesDir, `${rule}.md`);

		if (!existsSync(sourcePath)) {
			throw new Error(
				`Cannot sync conventions: ${CONVENTIONS_PACKAGE} ${version} does not ship ${RULES_DIR}/${rule}.md. Update CONVENTIONS_RULES to match the package.`,
			);
		}

		const expected = renderCopy(
			version,
			rule,
			readFileSync(sourcePath, 'utf8'),
		);
		const destination = path.join(docsDir, `${rule}.md`);
		const relativeDestination = `${DOCS_DIR}/${rule}.md`;

		if (check) {
			if (
				!existsSync(destination) ||
				readFileSync(destination, 'utf8') !== expected
			) {
				mismatched.push(relativeDestination);
			}
			continue;
		}

		mkdirSync(docsDir, { recursive: true });
		writeFileSync(destination, expected);
		written.push(relativeDestination);
	}

	return { version, written, mismatched };
};

const main = (): void => {
	const check = process.argv.includes('--check');
	const { version, written, mismatched } = syncConventions({
		rootDir: fileURLToPath(new URL('../../..', import.meta.url)),
		check,
	});

	if (check) {
		if (mismatched.length > 0) {
			console.error(
				`Conventions copies are stale for ${CONVENTIONS_PACKAGE} ${version}:`,
			);
			for (const file of mismatched) {
				console.error(`  - ${file}`);
			}
			console.error('Run pnpm conventions:sync to refresh the copies.');
			process.exit(1);
		}

		console.log(`Conventions copies match ${CONVENTIONS_PACKAGE} ${version}.`);
		return;
	}

	console.log(
		`Synced ${written.length} convention copy/copies from ${CONVENTIONS_PACKAGE} ${version}.`,
	);
};

if (
	process.argv[1] !== undefined &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	main();
}
