/**
 * WCAG 2 contrast maths shared by every contrast guard (unit and e2e), so the
 * hex → linear sRGB → relative luminance → ratio pipeline exists once.
 *
 * The 0.04045 cut-off is the sRGB transfer-function break-even. A few guards
 * historically used the older WCAG constant 0.03928; for the 0–255 integer
 * channels those guards feed it (resolved hex tokens and 8-bit canvas pixels)
 * both constants sit between channel 10 and 11, so the two formulas agree to
 * better than 1e-8. The focus-ring guards (`focus-ring-contrast.test.ts`,
 * `focus-ring-cascade.spec.ts`) feed fractional alpha-composited channels
 * instead: there the delta reaches ~5e-5 for ratios in their 3–7 band and up
 * to ~2.8e-4 for white text on a near-black surface, so a new assertion
 * within 1e-4 of its floor must pin the constant it measures against.
 */

export type Rgb = { r: number; g: number; b: number };
export type Rgba = Rgb & { a: number };

const HEX_PATTERN =
	/^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})$/;

/** True when `hex` is one of the supported `#rgb`, `#rgba`, `#rrggbb` or
 * `#rrggbbaa` forms. */
export const isHexColor = (hex: string): boolean =>
	HEX_PATTERN.test(hex.trim());

/** Parses `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` into channels plus alpha. */
export const parseHex = (hex: string): Rgba => {
	const match = HEX_PATTERN.exec(hex.trim());
	if (!match) {
		throw new Error(`Not a hex colour: ${hex}`);
	}

	let digits = match[1];
	if (digits.length === 3 || digits.length === 4) {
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
 * parsed channels. A string must be opaque: a translucent token is rejected
 * instead of being silently measured as opaque, so composite it over its
 * backdrop first and pass the resulting channels.
 */
export const contrastRatio = (
	foreground: Rgb | string,
	background: Rgb | string,
): number => {
	const toRgb = (colour: Rgb | string): Rgb => {
		if (typeof colour !== 'string') {
			return colour;
		}
		const parsed = parseHex(colour);
		if (parsed.a !== 1) {
			throw new Error(
				`Translucent colour ${colour} needs compositing before contrastRatio`,
			);
		}
		return parsed;
	};
	const foregroundLuminance = relativeLuminance(toRgb(foreground));
	const backgroundLuminance = relativeLuminance(toRgb(background));
	const lighter = Math.max(foregroundLuminance, backgroundLuminance);
	const darker = Math.min(foregroundLuminance, backgroundLuminance);

	return (lighter + 0.05) / (darker + 0.05);
};
