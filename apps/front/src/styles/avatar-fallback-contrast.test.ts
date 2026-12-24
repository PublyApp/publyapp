import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'vitest';

import { contrastRatio, parseHex } from './contrast-test-support';
import { resolveThemeToken } from './theme-token-test-support';

const rootDir = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
const appCss = readFileSync(path.join(rootDir, 'app.css'), 'utf8');
const SMALL_TEXT_CONTRAST_FLOOR = 4.5;
const AVATAR_BACKGROUND_TOKENS = [
	'--publy-avatar-1',
	'--publy-avatar-2',
	'--publy-avatar-3',
	'--publy-avatar-4',
	'--publy-avatar-5',
	'--publy-avatar-6',
	'--publy-avatar-7',
	'--publy-avatar-8',
] as const;

const resolveThemeHexToken = (
	header: ':root' | 'html.dark',
	token: string,
): string => {
	// #2360: tokens may be aliases onto radan-ui; resolve through both sheets.
	return resolveThemeToken(token, header === 'html.dark' ? 'dark' : 'light');
};

const mixOver = (top: string, alpha: number, under: string): string => {
	const a = parseHex(top);
	const b = parseHex(under);
	const channel = (x: number, y: number): string =>
		Math.round(x * alpha + y * (1 - alpha))
			.toString(16)
			.padStart(2, '0');
	return `#${channel(a.r, b.r)}${channel(a.g, b.g)}${channel(a.b, b.b)}`;
};

// The field look is radan-ui's `bg-field` (the Input, Textarea and select
// triggers share it): its placeholder and its focused fill (`bg-background`)
// must clear AA in both themes, and its hairline must stay the old field
// border (`--radan-ui-border`, now drawn as the raised-control ring).
describe('radan-ui field look', () => {
	test.each([
		['light', '--radan-ui-field'],
		['dark', '--radan-ui-field'],
		['light', '--radan-ui-background'],
		['dark', '--radan-ui-background'],
	] as const)(
		'input placeholder clears AA on the %s %s fill',
		(theme, fillToken) => {
			const fill = resolveThemeToken(fillToken, theme);
			const placeholder = resolveThemeToken(
				'--radan-ui-muted-foreground',
				theme,
			);

			expect(contrastRatio(placeholder, fill)).toBeGreaterThanOrEqual(
				SMALL_TEXT_CONTRAST_FLOOR,
			);
		},
	);

	test.each(['light', 'dark'] as const)(
		'the field keeps its %s hairline: the ring is the border token',
		(theme) => {
			expect(resolveThemeToken('--radan-ui-effect-raised-control', theme)).toBe(
				`0 0 0 1px ${resolveThemeToken('--radan-ui-border', theme)}`,
			);
		},
	);
});

describe('radan-ui aliased text pairs', () => {
	test.each([
		['light', '--radan-ui-background'],
		['light', '--radan-ui-card'],
		['dark', '--radan-ui-background'],
		['dark', '--radan-ui-card'],
	] as const)(
		'success alert text clears AA on its tint over %s %s',
		(theme, surfaceToken) => {
			const surface = resolveThemeToken(surfaceToken, theme);
			const tint =
				/color-mix\(\s*in srgb,\s*(#[0-9a-f]{6})\s+(\d+)%,\s*transparent\s*\)/i.exec(
					resolveThemeToken('--publy-alert-success-bg', theme),
				);
			expect(tint).not.toBeNull();
			const fill = mixOver(tint![1], Number(tint![2]) / 100, surface);
			const text = resolveThemeToken('--publy-alert-success-text', theme);

			expect(contrastRatio(text, fill)).toBeGreaterThanOrEqual(
				SMALL_TEXT_CONTRAST_FLOOR,
			);
		},
	);
});

describe('avatar fallback contrast', () => {
	test.each([
		['light', ':root'],
		['dark', 'html.dark'],
	] as const)(
		'keeps secondary foreground legible on the muted surface in the %s theme',
		(_theme, header) => {
			const foreground = resolveThemeHexToken(
				header,
				'--publy-foreground-secondary',
			);
			const background = resolveThemeHexToken(header, '--publy-surface-muted');

			expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(
				SMALL_TEXT_CONTRAST_FLOOR,
			);
		},
	);

	test.each([
		['light', ':root'],
		['dark', 'html.dark'],
	] as const)(
		'keeps every BrandTile and person avatar palette option legible in the %s theme',
		(_theme, header) => {
			const foreground = resolveThemeHexToken(
				header,
				'--publy-avatar-foreground',
			);

			for (const backgroundToken of AVATAR_BACKGROUND_TOKENS) {
				const background = resolveThemeHexToken(header, backgroundToken);
				expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(
					SMALL_TEXT_CONTRAST_FLOOR,
				);
			}
		},
	);

	test('wires person and invitation avatar tiles to every guarded palette option', () => {
		expect(appCss).toMatch(
			/\.publy-avatar-initials\s*\{[^}]*color:\s*var\(--publy-avatar-foreground\);[^}]*\}/s,
		);

		for (const [index, backgroundToken] of AVATAR_BACKGROUND_TOKENS.entries()) {
			expect(appCss).toContain(
				`.publy-avatar-initials[data-palette='${index + 1}']`,
			);
			expect(appCss).toMatch(
				new RegExp(
					`\\.publy-avatar-initials\\[data-palette='${index + 1}'\\]\\s*\\{[^}]*background:\\s*var\\(${backgroundToken}\\);[^}]*\\}`,
					's',
				),
			);
		}
	});
});
