/**
 * WCAG 2 contrast maths shared by every contrast guard (unit and e2e), so the
 * hex → linear sRGB → relative luminance → ratio pipeline exists once.
 *
 * The 0.04045 cut-off is the sRGB transfer-function break-even. A few guards
 * historically used the older WCAG constant 0.03928; for the 0–255 integer
 * channels those guards feed it (resolved hex tokens and 8-bit canvas pixels)
 * both constants sit between channel 10 and 11, so the two formulas agree to
 * better than 1e-8 and no measured ratio changes.
 */

export type Rgb = { r: number; g: number; b: number };
export type Rgba = Rgb & { a: number };

const HEX_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** True when `hex` is one of the supported `#rgb`, `#rrggbb`, `#rrggbbaa` forms. */
export const isHexColor = (hex: string): boolean =>
	HEX_PATTERN.test(hex.trim());

/** Parses `#rgb`, `#rrggbb` or `#rrggbbaa` into channels plus alpha. */
export const parseHex = (hex: string): Rgba => {
	const match = HEX_PATTERN.exec(hex.trim());
	if (!match) {
		throw new Error(`Not a hex colour: ${hex}`);
	}

	let digits = match[1];
	if (digits.length === 3) {
		digits = digits
			.split('')
			.map((digit) => digit + digit)
			.join('');
	}

	const channel = (start: number): number =>
		Number.parseInt(digits.slice(start, start + 2), 16);

	return {
		r: channel(0),
		g: channel(2),
		b: channel(4),
		a: digits.length === 8 ? channel(6) / 255 : 1,
	};
};

/** WCAG relative luminance of an sRGB colour (alpha is ignored). */
export const relativeLuminance = ({ r, g, b }: Rgb): number => {
	const linearize = (channel: number): number => {
		const value = channel / 255;
		if (value <= 0.04045) {
			return value / 12.92;
		}
		return ((value + 0.055) / 1.055) ** 2.4;
	};

	return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
};

/**
 * WCAG contrast ratio between two colours, given as hex strings or already
 * parsed channels (use the latter when a caller has composited alpha first).
 */
export const contrastRatio = (
	foreground: Rgb | string,
	background: Rgb | string,
): number => {
	const toRgb = (colour: Rgb | string): Rgb =>
		typeof colour === 'string' ? parseHex(colour) : colour;
	const foregroundLuminance = relativeLuminance(toRgb(foreground));
	const backgroundLuminance = relativeLuminance(toRgb(background));
	const lighter = Math.max(foregroundLuminance, backgroundLuminance);
	const darker = Math.min(foregroundLuminance, backgroundLuminance);

	return (lighter + 0.05) / (darker + 0.05);
};
