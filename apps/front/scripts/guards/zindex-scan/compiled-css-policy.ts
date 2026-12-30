import type { KnownRawZIndexDeclaration } from './shared.ts';

/**
 * The compiled-stylesheet gate policy: the documented raw `z-index:`
 * allow-list, the source name every diagnostic carries, and the minified
 * variant of the allowance the production build emits. Policy lives here, not
 * in the `shared.ts` kernel: a policy change touches this module only.
 */

/** The source name every compiled-stylesheet diagnostic carries. */
export const COMPILED_STYLESHEET_SOURCE = 'compiled stylesheet';

// ---------------------------------------------------------------------------
// The one raw `z-index:` declaration in app.css is deliberate: the sticky
// table header. `.publy-table-card`'s `overflow: hidden` does NOT establish a
// stacking context (it only clips), so the header's `z-index: 5` competes in
// the page-level stacking context — which is exactly why the value must stay
// below every scale tier: `--publy-z-raised` is 10, so nothing scale-routed
// collides. The header needs *some* z-index because the sticky cells are
// earlier in DOM order than the body rows they scroll over, and a later,
// painted body cell would otherwise cover them; the value just needs to be
// above those rows and below every tier. Inventing a scale tier for a single
// internal rule would widen the scale for no architectural gain. This is the
// documented out-of-scope bucket for raw CSS declarations — it is seen here,
// named, bound to its exact selector list and expected occurrence count, and
// reasoned about, not silently ignored.
// ---------------------------------------------------------------------------
// radan-ui's shared frame owns these layers (see DEPENDENCY_Z_UTILITIES).
const DEPENDENCY_LAYER_REASON =
	'Layer drawn by @radandevist/radan-ui (shared app frame, its phone drawer and its table): a variable the app ' +
	'may set on :root, or a fixed tier inside one of its own parts.';
const atRule = (name: string, params: string) => ({
	type: 'at-rule' as const,
	name,
	params,
});
const DEPENDENCY_Z_INDEX_DECLARATIONS: KnownRawZIndexDeclaration[] = [
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-\\(--rail-layer\\,1\\)',
		declaration: 'z-index: var(--rail-layer,1)',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-\\(--tooltip-layer\\,50\\)',
		declaration: 'z-index: var(--tooltip-layer,50)',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-\\(--sheet-layer\\,50\\)',
		declaration: 'z-index: var(--sheet-layer,50)',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-10',
		declaration: 'z-index: 10',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-3',
		declaration: 'z-index: 3',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-4',
		declaration: 'z-index: 4',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.first\\:z-1:first-child',
		declaration: 'z-index: 1',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.first\\:z-2:first-child',
		declaration: 'z-index: 2',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.first\\:z-3:first-child',
		declaration: 'z-index: 3',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.focus-visible\\:z-\\[2\\]:focus-visible',
		declaration: 'z-index: 2',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-30',
		declaration: 'z-index: 30',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [atRule('layer', 'utilities')],
		selector: '.z-\\(--menu-layer\\,var\\(--sheet-layer\\,50\\)\\)',
		declaration: 'z-index: var(--menu-layer,var(--sheet-layer,50))',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [
			atRule('layer', 'utilities'),
			atRule('media', 'not all and (width>=48rem)'),
		],
		selector: '.max-md\\:z-\\[45\\]',
		declaration: 'z-index: 45',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
	{
		ancestors: [
			atRule('layer', 'utilities'),
			atRule('media', 'not all and (width>=48rem)'),
		],
		selector: '.max-md\\:z-\\[46\\]',
		declaration: 'z-index: 46',
		count: 1,
		reason: DEPENDENCY_LAYER_REASON,
	},
];

export const KNOWN_RAW_Z_INDEX_DECLARATIONS: KnownRawZIndexDeclaration[] = [
	{
		ancestors: [{ type: 'at-rule', name: 'layer', params: 'components' }],
		selector:
			".publy-data-table thead [data-slot='table-column'], " +
			".publy-data-table thead [data-slot='table-sortable-column-header'], " +
			".publy-data-table thead [data-slot='table-selection-cell']",
		declaration: 'z-index: 5',
		count: 1,
		reason:
			'.publy-data-table thead sticky cells: lifted above the scrolled body rows ' +
			'inside the table scroll container, deliberately below --publy-z-raised: 10 ' +
			'(the card does not create a stacking context). Bound to this exact @layer ' +
			'ancestry, selector list, and expected occurrence count, so a raw z-index: 5 ' +
			'anywhere else reds.',
	},
];

/** The same allowance as the minified selectors the emitted stylesheet uses. */
export const KNOWN_EMITTED_RAW_Z_INDEX_DECLARATIONS: KnownRawZIndexDeclaration[] =
	[
		{
			...KNOWN_RAW_Z_INDEX_DECLARATIONS[0],
			selector:
				'.publy-data-table thead [data-slot=table-column],' +
				'.publy-data-table thead [data-slot=table-sortable-column-header],' +
				'.publy-data-table thead [data-slot=table-selection-cell]',
		},
		...DEPENDENCY_Z_INDEX_DECLARATIONS,
	];
