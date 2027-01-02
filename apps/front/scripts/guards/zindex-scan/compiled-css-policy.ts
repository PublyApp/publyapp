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
// app.css declares no raw `z-index:` of its own any more: the table header that
// needed one (`z-index: 5`) went with the hand-made table, and radan-ui's table
// brings its layers, listed below. A raw `z-index:` anywhere in app.css reds
// the guard; an allowance would be listed here, bound to its exact ancestry,
// selector and occurrence count.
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

export const KNOWN_RAW_Z_INDEX_DECLARATIONS: KnownRawZIndexDeclaration[] = [];

/** What the emitted stylesheet may hold: the layers of radan-ui's parts. */
export const KNOWN_EMITTED_RAW_Z_INDEX_DECLARATIONS: KnownRawZIndexDeclaration[] =
	DEPENDENCY_Z_INDEX_DECLARATIONS;
