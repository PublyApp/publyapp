/**
 * @vitest-environment jsdom
 *
 * Drawer surface flex chain guard (#990): scanner discovery and filesystem races.
 * One slice of the former drawer-form.test.tsx; the scanner, fixtures and
 * helpers live in drawer-form-guard-support.ts.
 */
import {
	existsSync,
	mkdirSync,
	rmSync,
	unlinkSync,
	writeFileSync,
} from 'node:fs';

import { describe, expect, test } from 'vitest';

import {
	TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_FILE,
	TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_PATH,
	TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_SOURCE,
	TEMPORARY_ALIASED_BARREL_PARTS_PATH,
	TEMPORARY_ALIASED_BARREL_PARTS_SOURCE,
	TEMPORARY_ALIASED_DRAWER_FILE,
	TEMPORARY_ALIASED_DRAWER_PATH,
	TEMPORARY_ALIASED_DRAWER_SOURCE,
	TEMPORARY_ALIASED_PARTS_DRAWER_FILE,
	TEMPORARY_ALIASED_PARTS_DRAWER_PATH,
	TEMPORARY_ALIASED_PARTS_DRAWER_SOURCE,
	TEMPORARY_BARREL_CALL_SITE_FILE,
	TEMPORARY_BARREL_CALL_SITE_PATH,
	TEMPORARY_BARREL_CALL_SITE_SOURCE,
	TEMPORARY_BARREL_PATH,
	TEMPORARY_BARREL_SOURCE,
	TEMPORARY_NAMESPACE_DRAWER_FILE,
	TEMPORARY_NAMESPACE_DRAWER_PATH,
	TEMPORARY_NAMESPACE_DRAWER_SOURCE,
	TEMPORARY_NEW_DRAWER_FILE,
	TEMPORARY_NEW_DRAWER_PATH,
	TEMPORARY_NEW_DRAWER_SOURCE,
	TEMPORARY_REGRESSED_DRAWER_FILE,
	TEMPORARY_REGRESSED_DRAWER_PATH,
	TEMPORARY_REGRESSED_DRAWER_SOURCE,
	fixturePath,
	fixtureRel,
	registerDrawerGuardLifecycle,
	scanDrawerSurfaces,
} from './__tests__/drawer-form-guard-support';

registerDrawerGuardLifecycle();

describe('drawer surface flex chain guard (#990)', () => {
	test('the scanner discovers a new drawer on disk by its DrawerBody + DrawerFooter tags', () => {
		writeFileSync(TEMPORARY_NEW_DRAWER_PATH, TEMPORARY_NEW_DRAWER_SOURCE);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(fixtureRel(TEMPORARY_NEW_DRAWER_FILE));
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_NEW_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NEW_DRAWER_PATH);
		}
	});

	test('ignores a fixture deleted after enumeration and before stat (#1484)', () => {
		writeFileSync(TEMPORARY_NEW_DRAWER_PATH, TEMPORARY_NEW_DRAWER_SOURCE);
		let deletedDuringScan = false;

		try {
			const scan = scanDrawerSurfaces({
				beforeStat: (filePath) => {
					if (filePath !== TEMPORARY_NEW_DRAWER_PATH) {
						return;
					}
					unlinkSync(TEMPORARY_NEW_DRAWER_PATH);
					deletedDuringScan = true;
				},
			});

			expect(deletedDuringScan).toBe(true);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_NEW_DRAWER_FILE),
			);
		} finally {
			if (existsSync(TEMPORARY_NEW_DRAWER_PATH)) {
				unlinkSync(TEMPORARY_NEW_DRAWER_PATH);
			}
		}
	});

	test('ignores an already-tracked fixture deleted before refreshFromFileSystemSync (#1484)', () => {
		const originalSource = TEMPORARY_NEW_DRAWER_SOURCE;
		const changedSource = `${originalSource}\n// force a refresh before the race\n`;
		let deletedDuringRefresh = false;

		try {
			writeFileSync(TEMPORARY_NEW_DRAWER_PATH, originalSource);
			const initialScan = scanDrawerSurfaces();
			expect(initialScan.discovered).toContain(
				fixtureRel(TEMPORARY_NEW_DRAWER_FILE),
			);

			writeFileSync(TEMPORARY_NEW_DRAWER_PATH, changedSource);
			const scan = scanDrawerSurfaces({
				beforeRefresh: (filePath) => {
					if (filePath !== TEMPORARY_NEW_DRAWER_PATH) {
						return;
					}
					unlinkSync(TEMPORARY_NEW_DRAWER_PATH);
					deletedDuringRefresh = true;
				},
			});

			expect(deletedDuringRefresh).toBe(true);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_NEW_DRAWER_FILE),
			);
		} finally {
			writeFileSync(TEMPORARY_NEW_DRAWER_PATH, originalSource);
		}
	});

	test('skips a fixture directory deleted before recursive readdir (#1484)', () => {
		const relativeDirectory =
			'src/components/ui/_drawer-disappearing-directory-proof';
		const directoryPath = fixturePath(relativeDirectory);
		const relativeFile = `${relativeDirectory}/fixture.tsx`;
		const filePath = fixturePath(relativeFile);
		let deletedDuringScan = false;
		mkdirSync(directoryPath, { recursive: true });
		writeFileSync(
			filePath,
			'export function DisappearingDrawerDirectory() {}\n',
		);

		try {
			const scan = scanDrawerSurfaces({
				beforeDirectoryRead: (directory) => {
					if (directory !== directoryPath) {
						return;
					}
					rmSync(directoryPath, { recursive: true, force: true });
					deletedDuringScan = true;
				},
			});

			expect(deletedDuringScan).toBe(true);
			expect(scan.discovered).not.toContain(fixtureRel(relativeFile));
		} finally {
			rmSync(directoryPath, { recursive: true, force: true });
		}
	});

	test('rethrows non-ENOENT drawer directory read failures (#1484)', () => {
		const relativeDirectory =
			'src/components/ui/_drawer-directory-read-failure-proof';
		const directoryPath = fixturePath(relativeDirectory);
		const expectedError = Object.assign(
			new Error('synthetic drawer directory permission failure'),
			{ code: 'EACCES' },
		);
		mkdirSync(directoryPath, { recursive: true });

		try {
			expect(() =>
				scanDrawerSurfaces({
					beforeDirectoryRead: (directory) => {
						if (directory === directoryPath) {
							throw expectedError;
						}
					},
				}),
			).toThrow('synthetic drawer directory permission failure');
		} finally {
			rmSync(directoryPath, { recursive: true, force: true });
		}
	});

	test('rethrows non-ENOENT stat failures (#1484)', () => {
		const relativeFile = 'src/components/ui/_drawer-stat-failure-proof.tsx';
		const filePath = fixturePath(relativeFile);
		const expectedError = Object.assign(
			new Error('synthetic drawer stat permission failure'),
			{ code: 'EACCES' },
		);
		writeFileSync(filePath, 'export function DrawerStatFailureProof() {}\n');

		try {
			expect(() =>
				scanDrawerSurfaces({
					beforeStat: (scannedPath) => {
						if (scannedPath === filePath) {
							throw expectedError;
						}
					},
				}),
			).toThrow('synthetic drawer stat permission failure');
		} finally {
			unlinkSync(filePath);
		}
	});

	test('rethrows non-ENOENT source read failures (#1484)', () => {
		const relativeFile = 'src/components/ui/_drawer-read-failure-proof.tsx';
		const filePath = fixturePath(relativeFile);
		const expectedError = Object.assign(
			new Error('synthetic drawer source permission failure'),
			{ code: 'EACCES' },
		);
		writeFileSync(filePath, 'export function DrawerReadFailureProof() {}\n');

		try {
			expect(() =>
				scanDrawerSurfaces({
					beforeReadSourceFile: (scannedPath) => {
						if (scannedPath === filePath) {
							throw expectedError;
						}
					},
				}),
			).toThrow('synthetic drawer source permission failure');
		} finally {
			unlinkSync(filePath);
		}
	});

	test('rethrows non-ENOENT refresh failures for an already-tracked source (#1484)', () => {
		const originalSource = TEMPORARY_NEW_DRAWER_SOURCE;
		const changedSource = `${originalSource}\n// force a refresh before the failure\n`;
		const expectedError = Object.assign(
			new Error('synthetic drawer refresh permission failure'),
			{ code: 'EACCES' },
		);

		try {
			writeFileSync(TEMPORARY_NEW_DRAWER_PATH, originalSource);
			scanDrawerSurfaces();
			writeFileSync(TEMPORARY_NEW_DRAWER_PATH, changedSource);

			expect(() =>
				scanDrawerSurfaces({
					beforeRefresh: (filePath) => {
						if (filePath === TEMPORARY_NEW_DRAWER_PATH) {
							throw expectedError;
						}
					},
				}),
			).toThrow('synthetic drawer refresh permission failure');
		} finally {
			writeFileSync(TEMPORARY_NEW_DRAWER_PATH, originalSource);
		}
	});

	test('the scanner discovers an aliased import of the shared DrawerForm', () => {
		writeFileSync(
			TEMPORARY_ALIASED_DRAWER_PATH,
			TEMPORARY_ALIASED_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ALIASED_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_ALIASED_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ALIASED_DRAWER_PATH);
		}
	});

	test('the scanner discovers a DrawerForm imported through a re-export barrel', () => {
		writeFileSync(TEMPORARY_BARREL_PATH, TEMPORARY_BARREL_SOURCE);
		writeFileSync(
			TEMPORARY_BARREL_CALL_SITE_PATH,
			TEMPORARY_BARREL_CALL_SITE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_BARREL_CALL_SITE_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_BARREL_CALL_SITE_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_BARREL_CALL_SITE_PATH);
			unlinkSync(TEMPORARY_BARREL_PATH);
		}
	});

	test('the scanner discovers drawer parts reached through a namespace import', () => {
		writeFileSync(
			TEMPORARY_NAMESPACE_DRAWER_PATH,
			TEMPORARY_NAMESPACE_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NAMESPACE_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_NAMESPACE_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NAMESPACE_DRAWER_PATH);
		}
	});

	test('a drawer wrapping DrawerBody + DrawerFooter in the plain Form is discovered and rejected', () => {
		writeFileSync(
			TEMPORARY_REGRESSED_DRAWER_PATH,
			TEMPORARY_REGRESSED_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_REGRESSED_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_REGRESSED_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_REGRESSED_DRAWER_PATH);
		}
	});

	test('a drawer wrapping ALIASED DrawerBody + DrawerFooter in the plain Form is discovered and rejected', () => {
		writeFileSync(
			TEMPORARY_ALIASED_PARTS_DRAWER_PATH,
			TEMPORARY_ALIASED_PARTS_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ALIASED_PARTS_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_ALIASED_PARTS_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ALIASED_PARTS_DRAWER_PATH);
		}
	});

	test('a drawer wrapping DrawerBody + DrawerFooter re-exported under aliases through a barrel is discovered and rejected', () => {
		writeFileSync(
			TEMPORARY_ALIASED_BARREL_PARTS_PATH,
			TEMPORARY_ALIASED_BARREL_PARTS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_PATH,
			TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ALIASED_BARREL_PARTS_CALL_SITE_PATH);
			unlinkSync(TEMPORARY_ALIASED_BARREL_PARTS_PATH);
		}
	});
});
