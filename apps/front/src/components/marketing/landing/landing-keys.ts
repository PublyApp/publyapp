/**
 * The translation-key lists the landing sections render. They live outside the
 * component files (a `.tsx` exports only components), and the missing-key test
 * reads them from here.
 */
export const CAPABILITY_FACT_KEYS = [
	'calendar',
	'composer',
	'approvals',
	'profiles',
	'dashboards',
	'permissions',
] as const;

export type CapabilityFactKey = (typeof CAPABILITY_FACT_KEYS)[number];

export const AUDIENCE_CELLS = [
	'role-access',
	'teams-agencies',
	'inhouse-operations',
	'small-studios',
] as const;

export const CLAIM_KEYS = ['plan', 'teamwork', 'traceability'] as const;

export const FAQ_ITEMS = ['0', '1', '2', '3'] as const;

export const PRICING_TIERS = [
	{ id: 'studio', featured: false },
	{ id: 'agency', featured: true },
	{ id: 'network', featured: false },
] as const;

export const TRIAL_STEPS = ['1', '2', '3'] as const;
