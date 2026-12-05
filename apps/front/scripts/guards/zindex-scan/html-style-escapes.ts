import { asciiLowerCase, cssParseFailureReason } from './shared.ts';
import type { ZIndexViolation } from './shared.ts';

/**
 * Static-HTML payload escapes: the `<style>` CSS and stylesheet `<link>` a
 * literal HTML string ships without going through the build graph. Split out
 * of `scanZIndexFile`; the two element kinds are separate scans composed by
 * `scanHtmlStyleEscapes`. The compiled-CSS gate is injected already bound to
 * its policy (allow-list, source name), so this walk passes only the payload
 * and the canonical scale tokens.
 */

/** The policy-bound CSS gate this walk needs. */
export type CompiledCssChecker = (
	css: string,
	canonicalScaleTokens: ReadonlySet<string> | null,
) => ZIndexViolation[];

type StaticHtmlStyleEscape = ZIndexViolation;

const scanHtmlStyleElements = (
	html: string,
	canonicalScaleTokens: ReadonlySet<string> | null,
	checkCompiledCss: CompiledCssChecker,
	escapes: StaticHtmlStyleEscape[],
): void => {
	const stylePattern = /<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi;
	let match;
	while ((match = stylePattern.exec(html))) {
		const css = match[1];
		let escape: ZIndexViolation;
		try {
			if (checkCompiledCss(css, canonicalScaleTokens).length === 0) {
				continue;
			}
			escape = {
				ruleId: 'z-index-style-element-shipped',
				message:
					'static HTML payload ships a <style> element whose CSS never ' +
					'becomes an emitted asset — route every z-index through ' +
					'the scale or import the stylesheet through the build graph.',
				source: match[0],
			};
		} catch (error) {
			escape = {
				ruleId: 'z-index-unparseable-static-css',
				message:
					'static HTML <style> payload cannot be parsed as CSS ' +
					`(${cssParseFailureReason(error)}) — the guard cannot ` +
					'inspect what ships; fix the payload or import the ' +
					'stylesheet through the build graph.',
				source: match[0],
			};
		}
		escapes.push(escape);
	}
};

const scanHtmlStylesheetLinks = (
	html: string,
	escapes: StaticHtmlStyleEscape[],
): void => {
	const linkPattern = /<link\b[^>]*>/gi;
	let match;
	while ((match = linkPattern.exec(html))) {
		const relValue = match[0].match(
			/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
		);
		const hrefValue = match[0].match(
			/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
		);
		const rel = relValue?.[1] ?? relValue?.[2] ?? relValue?.[3] ?? '';
		const href = hrefValue?.[1] ?? hrefValue?.[2] ?? hrefValue?.[3];
		const relTokens = rel
			.split(/[\t\n\f\r ]+/)
			.filter(Boolean)
			.map(asciiLowerCase);
		if (href != null && relTokens.includes('stylesheet')) {
			escapes.push({
				ruleId: 'z-index-opaque-stylesheet-link',
				message:
					'static HTML payload ships a stylesheet link as an opaque ' +
					'browser request instead of an emitted asset — import the ' +
					'stylesheet through the build graph.',
				source: match[0],
			});
		}
	}
};

/**
 * Every HTML `<style>` escape (a declaration walk over its text) and
 * stylesheet `<link>` (opaque, same as the JSX link rule) a static payload
 * ships. Only literal attribute values are read, so runtime-assembled HTML
 * stays in the declared runtime bucket. A payload the declaration walk cannot
 * parse is reported as opaque — never a crash, never a silent pass. A
 * `<style>` element closes at its `</style>` OR at EOF (browser fragment
 * parsing closes an open raw-text style element at the end of the input), so
 * an unterminated `<style>` still ships its CSS and must be walked — an
 * unparseable or partial static payload is never treated as compliant
 * (round-19 B3).
 */
export const scanHtmlStyleEscapes = (
	html: string,
	canonicalScaleTokens: ReadonlySet<string> | null,
	checkCompiledCss: CompiledCssChecker,
): StaticHtmlStyleEscape[] => {
	const escapes: StaticHtmlStyleEscape[] = [];
	scanHtmlStyleElements(html, canonicalScaleTokens, checkCompiledCss, escapes);
	scanHtmlStylesheetLinks(html, escapes);
	return escapes;
};
