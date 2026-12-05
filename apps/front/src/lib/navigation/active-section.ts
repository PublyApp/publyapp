/** Active tab section of a layout: the first route suffix the pathname ends
 * with, else the layout's home section. */
export const getActiveSection = <
	Suffix extends string,
	Fallback extends string,
>(
	pathname: string,
	suffixes: readonly Suffix[],
	fallback: Fallback,
): Suffix | Fallback => {
	const match = suffixes.find((suffix) => pathname.endsWith(`/${suffix}`));

	return match ?? fallback;
};
